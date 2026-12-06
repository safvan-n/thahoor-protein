import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { PhonePeService } from '../src/services/phonepeService';
import { createOrderSyncService } from '../src/services/orderSyncService';
import { createPaymentController } from '../src/controllers/paymentController';
import type { PhonePeConfig } from '../src/config/phonepe';

/**
 * Minimal in-memory Firestore mock supporting doc(), collection(), where(),
 * orderBy(), limit(), batch(), and runTransaction().
 */
class InMemoryFirestore {
    private store = new Map<string, Map<string, Record<string, any>>>();
    private autoIdCounter = 1;

    public seed(collectionName: string, docId: string, data: Record<string, any>) {
        if (!this.store.has(collectionName)) {
            this.store.set(collectionName, new Map());
        }
        this.store.get(collectionName)!.set(docId, structuredClone(data));
    }

    public getDocData(collectionName: string, docId: string) {
        return this.store.get(collectionName)?.get(docId);
    }

    private ensureCol(name: string) {
        if (!this.store.has(name)) {
            this.store.set(name, new Map());
        }
        return this.store.get(name)!;
    }

    public collection(name: string): any {
        const colMap = this.ensureCol(name);

        const makeDocRef = (id: string) => ({
            id,
            __col: name,
            get: async () => {
                const data = colMap.get(id);
                return {
                    id,
                    exists: data !== undefined,
                    data: () => (data ? structuredClone(data) : undefined),
                };
            },
            set: async (data: Record<string, any>) => {
                colMap.set(id, structuredClone(data));
            },
            update: async (updates: Record<string, any>) => {
                const existing = colMap.get(id) || {};
                colMap.set(id, structuredClone({ ...existing, ...updates }));
            },
        });

        const buildQuery = (
            filters: Array<{ field: string; op: string; value: any }> = [],
            orderField?: string,
            orderDir: 'asc' | 'desc' = 'asc',
            limitVal?: number
        ): any => ({
            where: (field: string, op: string, value: any) =>
                buildQuery([...filters, { field, op, value }], orderField, orderDir, limitVal),
            orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') =>
                buildQuery(filters, field, dir, limitVal),
            limit: (n: number) => buildQuery(filters, orderField, orderDir, n),
            get: async () => {
                let entries = Array.from(colMap.entries()).map(([id, data]) => ({
                    id,
                    data: structuredClone(data),
                }));

                for (const f of filters) {
                    entries = entries.filter((e) => {
                        const val = f.field.split('.').reduce((acc: any, k) => acc?.[k], e.data);
                        if (f.op === '==') return val === f.value;
                        return true;
                    });
                }

                if (orderField) {
                    entries.sort((a, b) => {
                        const av = String(a.data[orderField] ?? '');
                        const bv = String(b.data[orderField] ?? '');
                        return orderDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
                    });
                }

                if (typeof limitVal === 'number') {
                    entries = entries.slice(0, limitVal);
                }

                return {
                    empty: entries.length === 0,
                    docs: entries.map((e) => ({
                        id: e.id,
                        exists: true,
                        data: () => structuredClone(e.data),
                    })),
                };
            },
        });

        return {
            doc: (id?: string) => {
                const docId = id || `doc_${this.autoIdCounter++}`;
                return makeDocRef(docId);
            },
            ...buildQuery(),
        };
    }

    public batch(): any {
        const ops: Array<() => Promise<void>> = [];
        return {
            set: (ref: any, data: Record<string, any>) => {
                ops.push(() => ref.set(data));
            },
            update: (ref: any, updates: Record<string, any>) => {
                ops.push(() => ref.update(updates));
            },
            commit: async () => {
                for (const op of ops) {
                    await op();
                }
            },
        };
    }

    public async runTransaction<T>(fn: (t: any) => Promise<T>): Promise<T> {
        const txOps: Array<() => Promise<void>> = [];
        const tx = {
            get: (ref: any) => ref.get(),
            update: (ref: any, updates: Record<string, any>) => {
                txOps.push(() => ref.update(updates));
            },
            set: (ref: any, data: Record<string, any>) => {
                txOps.push(() => ref.set(data));
            },
        };
        const result = await fn(tx);
        for (const op of txOps) {
            await op();
        }
        return result;
    }
}

const TEST_CONFIG: PhonePeConfig = {
    env: 'sandbox',
    clientId: 'TEST_CLIENT_ID',
    clientSecret: 'TEST_CLIENT_SECRET',
    clientVersion: '1',
    webhookUsername: 'thahoor_webhook_user',
    webhookPassword: 'thahoor_webhook_pass',
    frontendUrl: 'https://thahoorprotein.in',
    oauthUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
    payUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay',
    statusBaseUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/order',
};

function makeMockResponse() {
    const res: any = {
        statusCode: 200,
        body: undefined as any,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: any) {
            this.body = payload;
            return this;
        },
    };
    return res as Response & { statusCode: number; body: any };
}

function setupHarness(statusResponder: (merchantOrderId: string) => any) {
    const db = new InMemoryFirestore();
    db.seed('products', '101', { name: 'Chicken Curry Cut', pricePerKg: 240, isAvailable: true });
    db.seed('deliveryZones', 'zone_1', {
        name: 'Kayamkulam Town',
        pincodes: ['690502'],
        deliveryFee: 20,
        isActive: true,
    });

    const emittedEvents: Array<{ event: string; payload: any }> = [];
    const orderSync = createOrderSyncService({
        db: db as unknown as FirebaseFirestore.Firestore,
        emitEvent: (event, payload) => emittedEvents.push({ event, payload }),
    });

    let oauthCalls = 0;
    let payCalls = 0;
    let lastPayBody: any = null;

    const mockFetch: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === TEST_CONFIG.oauthUrl) {
            oauthCalls += 1;
            return new Response(
                JSON.stringify({
                    access_token: 'mock_oauth_token_123',
                    expires_at: Math.floor(Date.now() / 1000) + 3600,
                    token_type: 'O-Bearer',
                }),
                { status: 200 }
            );
        }

        if (url === TEST_CONFIG.payUrl) {
            payCalls += 1;
            assert.equal((init?.headers as any)?.Authorization, 'O-Bearer mock_oauth_token_123');
            lastPayBody = JSON.parse(String(init?.body || '{}'));
            return new Response(
                JSON.stringify({
                    orderId: 'OMO_PHONEPE_ORDER_1',
                    state: 'PENDING',
                    expireAt: Date.now() + 1_200_000,
                    redirectUrl: `https://mercury-uat.phonepe.com/transact/uat_v2?token=mock_${lastPayBody.merchantOrderId}`,
                }),
                { status: 200 }
            );
        }

        if (url.startsWith(TEST_CONFIG.statusBaseUrl)) {
            const match = url.match(/\/order\/([^/]+)\/status/);
            const merchantOrderId = decodeURIComponent(match?.[1] || '');
            const statusPayload = statusResponder(merchantOrderId);
            return new Response(JSON.stringify(statusPayload), { status: 200 });
        }

        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    };

    const phonepe = new PhonePeService(mockFetch, () => TEST_CONFIG);
    const controller = createPaymentController({
        phonepe,
        orderSync,
        getConfig: () => TEST_CONFIG,
    });

    return {
        db,
        emittedEvents,
        orderSync,
        phonepe,
        controller,
        metrics: () => ({ oauthCalls, payCalls, lastPayBody }),
    };
}

function makeCreateRequest(overrides: Partial<any> = {}): any {
    return {
        user: { email: 'customer@example.com', uid: 'uid_cust_1' },
        body: {
            idempotencyKey: 'idem_key_1',
            items: [{ id: '101', qtyKg: 2 }], // 2 * 240 = 480 + 20 delivery = 500 INR (50000 paise)
            customer: {
                name: 'Ameen Khan',
                phone: '9876543210',
                address: {
                    street: 'Market Road',
                    city: 'Kayamkulam',
                    pincode: '690502',
                },
            },
            ...overrides,
        },
    };
}

test('1. Successful payment: creates order with DB-calculated amount, verifies status, confirms order & clears duplicates', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_PHONEPE_ORDER_1',
        merchantOrderId,
        state: 'COMPLETED',
        amount: 50000,
        paymentDetails: [
            {
                transactionId: 'OM_TXN_SUCCESS_999',
                paymentMode: 'UPI_INTENT',
                timestamp: Date.now(),
                amount: 50000,
                state: 'COMPLETED',
            },
        ],
    }));

    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), createRes);

    assert.equal(createRes.statusCode, 201);
    assert.equal(createRes.body.amount, 500);
    assert.ok(createRes.body.redirectUrl.includes('mercury-uat.phonepe.com'));
    assert.equal(harness.metrics().lastPayBody.amount, 50000);

    // Order must NOT be PAID before verification
    const initialOrder = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(initialOrder?.status, 'Pending Payment');
    assert.equal(initialOrder?.paymentStatus, 'PENDING');

    // Verify payment status server-side
    const statusReq: any = {
        user: { email: 'customer@example.com', uid: 'uid_cust_1' },
        params: { merchantTransactionId: createRes.body.merchantTransactionId },
    };
    const statusRes = makeMockResponse();
    await harness.controller.getPhonePePaymentStatus(statusReq, statusRes);

    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.success, true);
    assert.equal(statusRes.body.paymentStatus, 'COMPLETED');
    assert.equal(statusRes.body.orderPaymentStatus, 'PAID');
    assert.equal(statusRes.body.phonepeTransactionId, 'OM_TXN_SUCCESS_999');

    const updatedOrder = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(updatedOrder?.status, 'Placed');
    assert.equal(updatedOrder?.paymentStatus, 'PAID');
    assert.equal(harness.emittedEvents.filter((e) => e.event === 'newOrder').length, 1);

    // OAuth token should have been cached across create + status calls
    assert.equal(harness.metrics().oauthCalls, 1);
});

test('2. Failed payment: updates order to Cancelled and paymentStatus to FAILED', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_PHONEPE_ORDER_1',
        merchantOrderId,
        state: 'FAILED',
        amount: 50000,
        errorCode: 'PAYMENT_ERROR',
        paymentDetails: [
            {
                transactionId: 'OM_TXN_FAIL_1',
                paymentMode: 'UPI_COLLECT',
                state: 'FAILED',
                errorCode: 'AUTHORIZATION_ERROR',
            },
        ],
    }));

    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), createRes);

    const statusRes = makeMockResponse();
    await harness.controller.getPhonePePaymentStatus(
        {
            user: { email: 'customer@example.com' },
            params: { merchantTransactionId: createRes.body.merchantTransactionId },
        } as any,
        statusRes
    );

    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.success, false);
    assert.equal(statusRes.body.paymentStatus, 'FAILED');
    assert.equal(statusRes.body.orderPaymentStatus, 'FAILED');

    const updatedOrder = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(updatedOrder?.status, 'Cancelled');
    assert.equal(updatedOrder?.paymentStatus, 'FAILED');
    assert.equal(harness.emittedEvents.filter((e) => e.event === 'newOrder').length, 0);
});

test('3. Pending payment: keeps order in Pending Payment and does not mark PAID', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_PHONEPE_ORDER_1',
        merchantOrderId,
        state: 'PENDING',
        amount: 50000,
    }));

    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), createRes);

    const statusRes = makeMockResponse();
    await harness.controller.getPhonePePaymentStatus(
        {
            user: { email: 'customer@example.com' },
            params: { merchantTransactionId: createRes.body.merchantTransactionId },
        } as any,
        statusRes
    );

    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.success, false);
    assert.equal(statusRes.body.paymentStatus, 'PENDING');
    assert.equal(statusRes.body.orderPaymentStatus, 'PENDING');

    const order = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(order?.status, 'Pending Payment');
    assert.equal(order?.paymentStatus, 'PENDING');
});

test('4. Cancelled payment: marks order Cancelled and preserves paymentStatus CANCELLED', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_PHONEPE_ORDER_1',
        merchantOrderId,
        state: 'CANCELLED',
        amount: 50000,
    }));

    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), createRes);

    const statusRes = makeMockResponse();
    await harness.controller.getPhonePePaymentStatus(
        {
            user: { email: 'customer@example.com' },
            params: { merchantTransactionId: createRes.body.merchantTransactionId },
        } as any,
        statusRes
    );

    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.paymentStatus, 'CANCELLED');
    assert.equal(statusRes.body.orderPaymentStatus, 'CANCELLED');

    const order = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(order?.status, 'Cancelled');
});

test('5. Webhook verification: rejects invalid Authorization header with 401 and accepts valid SHA-256 auth', async () => {
    const harness = setupHarness(() => ({}));
    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), createRes);
    const merchantTransactionId = createRes.body.merchantTransactionId;

    // Invalid signature
    const badRes = makeMockResponse();
    await harness.controller.handlePhonePeWebhook(
        {
            headers: { authorization: 'invalid_hash_value' },
            body: {
                event: 'checkout.order.completed',
                payload: {
                    orderId: 'OMO_1',
                    merchantOrderId: merchantTransactionId,
                    state: 'COMPLETED',
                    amount: 50000,
                },
            },
        } as Request,
        badRes
    );
    assert.equal(badRes.statusCode, 401);

    // Valid SHA-256(username:password)
    const validAuth = crypto
        .createHash('sha256')
        .update(`${TEST_CONFIG.webhookUsername}:${TEST_CONFIG.webhookPassword}`)
        .digest('hex');

    const goodRes = makeMockResponse();
    await harness.controller.handlePhonePeWebhook(
        {
            headers: { authorization: validAuth },
            body: {
                event: 'checkout.order.completed',
                payload: {
                    orderId: 'OMO_1',
                    merchantOrderId: merchantTransactionId,
                    state: 'COMPLETED',
                    amount: 50000,
                    paymentDetails: [
                        {
                            transactionId: 'OM_WEBHOOK_TXN_1',
                            paymentMode: 'UPI_QR',
                            state: 'COMPLETED',
                        },
                    ],
                },
            },
        } as Request,
        goodRes
    );

    assert.equal(goodRes.statusCode, 200);
    assert.equal(goodRes.body.received, true);
    assert.equal(goodRes.body.paymentStatus, 'COMPLETED');

    const order = harness.db.getDocData('orders', createRes.body.orderDocId);
    assert.equal(order?.paymentStatus, 'PAID');
    assert.equal(order?.phonepeTransactionId, 'OM_WEBHOOK_TXN_1');
});

test('6. Duplicate payment & amount tampering prevention', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_PHONEPE_ORDER_1',
        merchantOrderId,
        state: 'COMPLETED',
        amount: 50000,
    }));

    // Same idempotencyKey should reuse the pending session instead of calling PhonePe twice
    const res1 = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), res1);
    const res2 = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest(), res2);

    assert.equal(res1.statusCode, 201);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.reused, true);
    assert.equal(res2.body.merchantTransactionId, res1.body.merchantTransactionId);
    assert.equal(harness.metrics().payCalls, 1);

    // Complete payment via webhook, then replay webhook + stale FAILED webhook
    const validAuth = crypto
        .createHash('sha256')
        .update(`${TEST_CONFIG.webhookUsername}:${TEST_CONFIG.webhookPassword}`)
        .digest('hex');

    const wh1 = makeMockResponse();
    await harness.controller.handlePhonePeWebhook(
        {
            headers: { authorization: validAuth },
            body: {
                event: 'checkout.order.completed',
                payload: {
                    orderId: 'OMO_1',
                    merchantOrderId: res1.body.merchantTransactionId,
                    state: 'COMPLETED',
                    amount: 50000,
                },
            },
        } as Request,
        wh1
    );
    assert.equal(wh1.body.alreadyProcessed, false);

    // Replay same completed webhook
    const wh2 = makeMockResponse();
    await harness.controller.handlePhonePeWebhook(
        {
            headers: { authorization: validAuth },
            body: {
                event: 'checkout.order.completed',
                payload: {
                    orderId: 'OMO_1',
                    merchantOrderId: res1.body.merchantTransactionId,
                    state: 'COMPLETED',
                    amount: 50000,
                },
            },
        } as Request,
        wh2
    );
    assert.equal(wh2.body.alreadyProcessed, true);
    assert.equal(harness.emittedEvents.filter((e) => e.event === 'newOrder').length, 1);

    // Tampered amount mismatch must be rejected with 409
    const tamperedRes = makeMockResponse();
    await harness.controller.createPhonePePayment(
        makeCreateRequest({ idempotencyKey: 'idem_tamper' }),
        tamperedRes
    );
    const badAmountWh = makeMockResponse();
    await harness.controller.handlePhonePeWebhook(
        {
            headers: { authorization: validAuth },
            body: {
                event: 'checkout.order.completed',
                payload: {
                    orderId: 'OMO_2',
                    merchantOrderId: tamperedRes.body.merchantTransactionId,
                    state: 'COMPLETED',
                    amount: 100, // Tampered ₹1 instead of ₹500
                },
            },
        } as Request,
        badAmountWh
    );
    assert.equal(badAmountWh.statusCode, 409);
    const unpaidOrder = harness.db.getDocData('orders', tamperedRes.body.orderDocId);
    assert.equal(unpaidOrder?.paymentStatus, 'PENDING');
});

test('7 & 8. Payment status sync & transaction history retrieval', async () => {
    const harness = setupHarness((merchantOrderId) => ({
        orderId: 'OMO_SYNC_1',
        merchantOrderId,
        state: 'COMPLETED',
        amount: 50000,
        paymentDetails: [{ transactionId: 'OM_SYNC_TXN', paymentMode: 'CARD', state: 'COMPLETED' }],
    }));

    const createRes = makeMockResponse();
    await harness.controller.createPhonePePayment(makeCreateRequest({ idempotencyKey: 'idem_hist' }), createRes);

    const statusRes = makeMockResponse();
    await harness.controller.getPhonePePaymentStatus(
        {
            user: { email: 'customer@example.com' },
            params: { merchantTransactionId: createRes.body.merchantTransactionId },
        } as any,
        statusRes
    );
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.orderId, createRes.body.orderId);

    const historyRes = makeMockResponse();
    await harness.controller.getTransactionHistory(
        {
            user: { email: 'customer@example.com' },
            query: {},
        } as any,
        historyRes
    );

    assert.equal(historyRes.statusCode, 200);
    assert.equal(historyRes.body.length, 1);
    assert.equal(historyRes.body[0].merchantTransactionId, createRes.body.merchantTransactionId);
    assert.equal(historyRes.body[0].paymentStatus, 'COMPLETED');
    assert.equal(historyRes.body[0].phonepeTransactionId, 'OM_SYNC_TXN');
    assert.equal(historyRes.body[0].refundStatus, 'NONE');
});

