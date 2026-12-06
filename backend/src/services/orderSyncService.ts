import crypto from 'crypto';
import { adminDb } from '../lib/firebase-admin';
import { emitSocketEvent } from '../lib/socket';
import type { PhonePeOrderStatusResponse } from './phonepeService';

export type PaymentStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type OrderPaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
export type RefundStatus = 'NONE' | 'PENDING' | 'COMPLETED' | 'FAILED';

export interface CheckoutItemInput {
    id: string;
    qtyKg: number;
}

export interface CustomerDetailsInput {
    name: string;
    email: string;
    phone: string;
    uid?: string;
    address: {
        street: string;
        city: string;
        pincode: string;
        landmark?: string;
    };
    location?: { lat: number; lng: number } | null;
}

export interface AuthoritativeOrderTotals {
    items: Array<{ id: string; name: string; qty: number; price: number }>;
    subtotal: number;
    deliveryFee: number;
    totalAmount: number;
    amountPaise: number;
    matchedZoneName: string;
}

export interface TransactionRecord {
    id?: string;
    orderDocId: string;
    orderId: string;
    merchantTransactionId: string;
    phonepeOrderId?: string;
    phonepeTransactionId?: string;
    customerId: string;
    customerEmail: string;
    amount: number;
    amountPaise: number;
    paymentStatus: PaymentStatus;
    paymentMode?: string;
    refundStatus: RefundStatus;
    redirectUrl?: string;
    expireAt?: number;
    idempotencyKey?: string;
    errorCode?: string;
    detailedErrorCode?: string;
    eventHistory?: Array<{
        source: 'status_api' | 'webhook' | 'create' | 'cancel';
        state: string;
        event?: string;
        timestamp: string;
    }>;
    createdAt: string;
    updatedAt: string;
    paidAt?: string;
}

export class OrderValidationError extends Error {
    public statusCode: number;
    constructor(message: string, statusCode = 400) {
        super(message);
        this.name = 'OrderValidationError';
        this.statusCode = statusCode;
    }
}

export interface SyncPaymentResult {
    alreadyProcessed: boolean;
    transitionedToPaid: boolean;
    paymentStatus: PaymentStatus;
    orderPaymentStatus: OrderPaymentStatus;
    orderDocId: string;
    orderId: string;
    merchantTransactionId: string;
    phonepeOrderId?: string;
    phonepeTransactionId?: string;
    paymentMode?: string;
    amount: number;
    paidAt?: string;
    order?: Record<string, any>;
}

const DEFAULT_FALLBACK_ZONES = [
    {
        id: 'zone_kayamkulam_default',
        name: 'Kayamkulam Town',
        pincodes: ['690502'],
        deliveryFee: 0,
        isActive: true,
    },
];

export interface OrderSyncDependencies {
    db: FirebaseFirestore.Firestore;
    emitEvent: (event: string, payload: unknown) => void;
}

const defaultDeps: OrderSyncDependencies = {
    db: adminDb,
    emitEvent: (event: string, payload: unknown) => {
        try {
            emitSocketEvent(event, payload);
        } catch (err) {
            console.warn('Socket emit warning:', err);
        }
    },
};

export function createOrderSyncService(deps: OrderSyncDependencies = defaultDeps) {
    const ordersCol = deps.db.collection('orders');
    const productsCol = deps.db.collection('products');
    const zonesCol = deps.db.collection('deliveryZones');
    const transactionsCol = deps.db.collection('transactions');

    async function computeAuthoritativeOrderTotals(
        rawItems: CheckoutItemInput[],
        rawPincode: string
    ): Promise<AuthoritativeOrderTotals> {
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
            throw new OrderValidationError('Cart must contain at least one item.', 400);
        }

        const cleanPincode = String(rawPincode || '').replace(/\D/g, '');
        if (cleanPincode.length !== 6) {
            throw new OrderValidationError('A valid 6-digit delivery pincode is required.', 400);
        }

        const verifiedItems: Array<{ id: string; name: string; qty: number; price: number }> = [];
        let subtotal = 0;

        for (const item of rawItems) {
            if (!item || typeof item.id !== 'string' || !item.id.trim()) {
                throw new OrderValidationError('Each cart item must have a valid product ID.', 400);
            }
            const qty = Number(item.qtyKg);
            if (!Number.isFinite(qty) || qty <= 0 || qty > 100) {
                throw new OrderValidationError('Item quantity must be between 0.1 kg and 100 kg.', 400);
            }

            const productSnap = await productsCol.doc(item.id).get();
            if (!productSnap.exists) {
                throw new OrderValidationError(`Product not found in catalog: ${item.id}`, 400);
            }

            const productData = productSnap.data() || {};
            if (productData.isAvailable === false) {
                throw new OrderValidationError(`${productData.name || 'Product'} is currently out of stock.`, 400);
            }

            const unitPrice = Number(productData.pricePerKg);
            if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
                throw new OrderValidationError(`Invalid price configuration for ${productData.name || item.id}.`, 500);
            }

            const lineTotal = Math.round(unitPrice * qty * 100) / 100;
            subtotal += lineTotal;
            verifiedItems.push({
                id: item.id,
                name: String(productData.name || 'Product'),
                qty,
                price: unitPrice,
            });
        }

        subtotal = Math.round(subtotal);

        const zoneSnapshot = await zonesCol.get();
        const zones = zoneSnapshot.empty
            ? DEFAULT_FALLBACK_ZONES
            : zoneSnapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

        const matchedZone = zones.find(
            (z: any) =>
                z.isActive !== false &&
                Array.isArray(z.pincodes) &&
                z.pincodes.some((p: string) => String(p).trim() === cleanPincode)
        );

        if (!matchedZone) {
            throw new OrderValidationError(
                `Delivery is not currently available for pincode ${cleanPincode}.`,
                400
            );
        }

        const deliveryFee = Math.max(0, Math.round(Number(matchedZone.deliveryFee || 0)));
        const totalAmount = subtotal + deliveryFee;
        const amountPaise = Math.round(totalAmount * 100);

        if (amountPaise < 100) {
            throw new OrderValidationError('Order total must be at least ₹1.', 400);
        }

        return {
            items: verifiedItems,
            subtotal,
            deliveryFee,
            totalAmount,
            amountPaise,
            matchedZoneName: String(matchedZone.name || 'Standard'),
        };
    }

    async function findReusablePendingTransaction(
        customerEmail: string,
        idempotencyKey?: string
    ): Promise<TransactionRecord | null> {
        if (!idempotencyKey) return null;
        const snap = await transactionsCol
            .where('idempotencyKey', '==', idempotencyKey)
            .limit(5)
            .get();

        for (const doc of snap.docs) {
            const data = doc.data() as TransactionRecord;
            if (
                data.customerEmail === customerEmail &&
                data.paymentStatus === 'PENDING' &&
                data.redirectUrl &&
                (!data.expireAt || Date.now() < data.expireAt - 30_000)
            ) {
                return { id: doc.id, ...data };
            }
        }
        return null;
    }

    async function createPendingPhonePeOrder(params: {
        customer: CustomerDetailsInput;
        items: CheckoutItemInput[];
        idempotencyKey?: string;
    }): Promise<{
        reused: boolean;
        orderDocId: string;
        txDocId: string;
        orderId: string;
        merchantTransactionId: string;
        totals: AuthoritativeOrderTotals;
        redirectUrl?: string;
    }> {
        const cleanEmail = params.customer.email.trim().toLowerCase();
        const totals = await computeAuthoritativeOrderTotals(params.items, params.customer.address.pincode);

        const existing = await findReusablePendingTransaction(cleanEmail, params.idempotencyKey);
        if (existing && existing.amountPaise === totals.amountPaise && existing.id) {
            return {
                reused: true,
                orderDocId: existing.orderDocId,
                txDocId: existing.id,
                orderId: existing.orderId,
                merchantTransactionId: existing.merchantTransactionId,
                totals,
                redirectUrl: existing.redirectUrl,
            };
        }

        const timestamp = new Date().toISOString();
        const orderId = `ORD-${Date.now().toString().slice(-6)}`;
        const merchantTransactionId = `TP_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const orderRef = ordersCol.doc();
        const txRef = transactionsCol.doc(merchantTransactionId);

        const orderPayload = {
            orderId,
            status: 'Pending Payment',
            subtotal: totals.subtotal,
            deliveryFee: totals.deliveryFee,
            totalAmount: totals.totalAmount,
            items: totals.items.map(({ name, qty, price }) => ({ name, qty, price })),
            customer: {
                name: params.customer.name.trim(),
                email: cleanEmail,
                phone: params.customer.phone.trim(),
                uid: params.customer.uid || '',
                address: {
                    street: params.customer.address.street.trim(),
                    city: params.customer.address.city.trim(),
                    pincode: params.customer.address.pincode.replace(/\D/g, '').slice(0, 6),
                    landmark: params.customer.address.landmark?.trim() || '',
                },
                location: params.customer.location || null,
            },
            paymentMethod: 'PHONEPE',
            paymentStatus: 'PENDING' as OrderPaymentStatus,
            merchantTransactionId,
            refundStatus: 'NONE' as RefundStatus,
            idempotencyKey: params.idempotencyKey || '',
            isArchived: false,
            isDeletedByUser: false,
            createdAt: timestamp,
            updatedAt: timestamp,
        };

        const txPayload: TransactionRecord = {
            orderDocId: orderRef.id,
            orderId,
            merchantTransactionId,
            customerId: params.customer.uid || cleanEmail,
            customerEmail: cleanEmail,
            amount: totals.totalAmount,
            amountPaise: totals.amountPaise,
            paymentStatus: 'PENDING',
            refundStatus: 'NONE',
            idempotencyKey: params.idempotencyKey || '',
            eventHistory: [
                {
                    source: 'create',
                    state: 'PENDING',
                    timestamp,
                },
            ],
            createdAt: timestamp,
            updatedAt: timestamp,
        };

        const batch = deps.db.batch();
        batch.set(orderRef, orderPayload);
        batch.set(txRef, txPayload);
        await batch.commit();

        return {
            reused: false,
            orderDocId: orderRef.id,
            txDocId: txRef.id,
            orderId,
            merchantTransactionId,
            totals,
        };
    }

    async function attachPhonePeSession(params: {
        orderDocId: string;
        txDocId: string;
        phonepeOrderId: string;
        redirectUrl: string;
        expireAt?: number;
    }): Promise<void> {
        const timestamp = new Date().toISOString();
        const batch = deps.db.batch();
        batch.update(ordersCol.doc(params.orderDocId), {
            phonepeOrderId: params.phonepeOrderId,
            updatedAt: timestamp,
        });
        batch.update(transactionsCol.doc(params.txDocId), {
            phonepeOrderId: params.phonepeOrderId,
            redirectUrl: params.redirectUrl,
            expireAt: params.expireAt || null,
            updatedAt: timestamp,
        });
        await batch.commit();
    }

    async function markInitiationFailed(orderDocId: string, txDocId: string, reason: string): Promise<void> {
        const timestamp = new Date().toISOString();
        const batch = deps.db.batch();
        batch.update(ordersCol.doc(orderDocId), {
            status: 'Cancelled',
            paymentStatus: 'FAILED',
            updatedAt: timestamp,
        });
        batch.update(transactionsCol.doc(txDocId), {
            paymentStatus: 'FAILED',
            errorCode: 'INITIATION_FAILED',
            detailedErrorCode: reason.slice(0, 200),
            updatedAt: timestamp,
        });
        await batch.commit();
    }

    function mapPhonePeState(state: string): PaymentStatus {
        const normalized = String(state || '').toUpperCase();
        if (normalized === 'COMPLETED') return 'COMPLETED';
        if (normalized === 'FAILED') return 'FAILED';
        if (normalized === 'CANCELLED') return 'CANCELLED';
        return 'PENDING';
    }

    async function syncPaymentStatus(params: {
        merchantTransactionId: string;
        phonepeStatus: PhonePeOrderStatusResponse;
        source: 'status_api' | 'webhook';
        eventName?: string;
    }): Promise<SyncPaymentResult> {
        const txRef = transactionsCol.doc(params.merchantTransactionId);
        const timestamp = new Date().toISOString();

        const result = await deps.db.runTransaction(async (t) => {
            const txSnap = await t.get(txRef);
            if (!txSnap.exists) {
                throw new OrderValidationError(
                    `Transaction not found for merchantTransactionId: ${params.merchantTransactionId}`,
                    404
                );
            }

            const txData = txSnap.data() as TransactionRecord;
            const orderRef = ordersCol.doc(txData.orderDocId);
            const orderSnap = await t.get(orderRef);

            if (!orderSnap.exists) {
                throw new OrderValidationError(`Order not found for transaction ${params.merchantTransactionId}`, 404);
            }

            const orderData = orderSnap.data() || {};

            // Security check: validate authoritative amount in paise
            if (
                params.phonepeStatus.amount !== undefined &&
                Number(params.phonepeStatus.amount) !== Number(txData.amountPaise)
            ) {
                throw new OrderValidationError(
                    `Amount mismatch detected. Expected ${txData.amountPaise} paise, received ${params.phonepeStatus.amount} paise.`,
                    409
                );
            }

            const incomingPaymentStatus = mapPhonePeState(params.phonepeStatus.state);
            const latestDetail = Array.isArray(params.phonepeStatus.paymentDetails) &&
                params.phonepeStatus.paymentDetails.length > 0
                ? params.phonepeStatus.paymentDetails[params.phonepeStatus.paymentDetails.length - 1]
                : undefined;

            const phonepeTransactionId = latestDetail?.transactionId || txData.phonepeTransactionId || '';
            const paymentMode = latestDetail?.paymentMode || txData.paymentMode || '';
            const errorCode = latestDetail?.errorCode || params.phonepeStatus.errorCode || '';
            const detailedErrorCode =
                latestDetail?.detailedErrorCode || params.phonepeStatus.detailedErrorCode || '';

            // Prevent duplicate processing or downgrading an already completed payment
            if (txData.paymentStatus === 'COMPLETED') {
                return {
                    alreadyProcessed: true,
                    transitionedToPaid: false,
                    paymentStatus: 'COMPLETED' as PaymentStatus,
                    orderPaymentStatus: 'PAID' as OrderPaymentStatus,
                    orderDocId: txData.orderDocId,
                    orderId: txData.orderId,
                    merchantTransactionId: txData.merchantTransactionId,
                    phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId,
                    phonepeTransactionId,
                    paymentMode,
                    amount: txData.amount,
                    paidAt: txData.paidAt,
                    order: { id: orderSnap.id, ...orderData },
                    stateChanged: false,
                };
            }

            const nextHistory = [
                ...(Array.isArray(txData.eventHistory) ? txData.eventHistory : []),
                {
                    source: params.source,
                    state: incomingPaymentStatus,
                    ...(params.eventName ? { event: params.eventName } : {}),
                    timestamp,
                },
            ];

            if (incomingPaymentStatus === 'COMPLETED') {
                const orderUpdates = {
                    status: orderData.status === 'Pending Payment' ? 'Placed' : orderData.status,
                    paymentStatus: 'PAID' as OrderPaymentStatus,
                    phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId || '',
                    phonepeTransactionId,
                    paymentMode,
                    paidAt: timestamp,
                    updatedAt: timestamp,
                };

                t.update(txRef, {
                    paymentStatus: 'COMPLETED',
                    phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId || '',
                    phonepeTransactionId,
                    paymentMode,
                    errorCode: '',
                    detailedErrorCode: '',
                    paidAt: timestamp,
                    updatedAt: timestamp,
                    eventHistory: nextHistory,
                });

                t.update(orderRef, orderUpdates);

                return {
                    alreadyProcessed: false,
                    transitionedToPaid: true,
                    paymentStatus: 'COMPLETED' as PaymentStatus,
                    orderPaymentStatus: 'PAID' as OrderPaymentStatus,
                    orderDocId: txData.orderDocId,
                    orderId: txData.orderId,
                    merchantTransactionId: txData.merchantTransactionId,
                    phonepeOrderId: orderUpdates.phonepeOrderId,
                    phonepeTransactionId,
                    paymentMode,
                    amount: txData.amount,
                    paidAt: timestamp,
                    order: { id: orderSnap.id, ...orderData, ...orderUpdates },
                    stateChanged: true,
                };
            }

            if (incomingPaymentStatus === 'FAILED' || incomingPaymentStatus === 'CANCELLED') {
                const nextOrderPaymentStatus: OrderPaymentStatus =
                    incomingPaymentStatus === 'CANCELLED' ? 'CANCELLED' : 'FAILED';

                const orderUpdates = {
                    status: orderData.status === 'Pending Payment' ? 'Cancelled' : orderData.status,
                    paymentStatus: nextOrderPaymentStatus,
                    phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId || '',
                    phonepeTransactionId,
                    paymentMode,
                    updatedAt: timestamp,
                };

                t.update(txRef, {
                    paymentStatus: incomingPaymentStatus,
                    phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId || '',
                    phonepeTransactionId,
                    paymentMode,
                    errorCode,
                    detailedErrorCode,
                    updatedAt: timestamp,
                    eventHistory: nextHistory,
                });

                t.update(orderRef, orderUpdates);

                return {
                    alreadyProcessed: txData.paymentStatus === incomingPaymentStatus,
                    transitionedToPaid: false,
                    paymentStatus: incomingPaymentStatus,
                    orderPaymentStatus: nextOrderPaymentStatus,
                    orderDocId: txData.orderDocId,
                    orderId: txData.orderId,
                    merchantTransactionId: txData.merchantTransactionId,
                    phonepeOrderId: orderUpdates.phonepeOrderId,
                    phonepeTransactionId,
                    paymentMode,
                    amount: txData.amount,
                    order: { id: orderSnap.id, ...orderData, ...orderUpdates },
                    stateChanged: txData.paymentStatus !== incomingPaymentStatus,
                };
            }

            // Still PENDING
            t.update(txRef, {
                phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId || '',
                updatedAt: timestamp,
                eventHistory: nextHistory,
            });

            return {
                alreadyProcessed: false,
                transitionedToPaid: false,
                paymentStatus: 'PENDING' as PaymentStatus,
                orderPaymentStatus: 'PENDING' as OrderPaymentStatus,
                orderDocId: txData.orderDocId,
                orderId: txData.orderId,
                merchantTransactionId: txData.merchantTransactionId,
                phonepeOrderId: params.phonepeStatus.orderId || txData.phonepeOrderId,
                phonepeTransactionId,
                paymentMode,
                amount: txData.amount,
                order: { id: orderSnap.id, ...orderData },
                stateChanged: false,
            };
        });

        if (result.transitionedToPaid && result.order) {
            deps.emitEvent('newOrder', result.order);
            deps.emitEvent('orderUpdated', result.order);
        } else if (result.stateChanged && result.order) {
            deps.emitEvent('orderUpdated', result.order);
        }

        const { stateChanged: _stateChanged, ...publicResult } = result;
        return publicResult;
    }

    async function getTransactionByMerchantId(merchantTransactionId: string): Promise<TransactionRecord | null> {
        const snap = await transactionsCol.doc(merchantTransactionId).get();
        if (!snap.exists) return null;
        return { id: snap.id, ...(snap.data() as TransactionRecord) };
    }

    async function getTransactionHistory(options: {
        customerEmail?: string;
        isAdmin?: boolean;
        limitCount?: number;
    }): Promise<TransactionRecord[]> {
        const limitVal = Math.min(options.limitCount || 50, 100);
        if (options.isAdmin) {
            const snap = await transactionsCol.orderBy('createdAt', 'desc').limit(limitVal).get();
            return snap.docs.map((d) => ({ id: d.id, ...(d.data() as TransactionRecord) }));
        }
        if (!options.customerEmail) return [];

        const snap = await transactionsCol
            .where('customerEmail', '==', options.customerEmail.toLowerCase())
            .get();

        return snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as TransactionRecord) }))
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .slice(0, limitVal);
    }

    return {
        computeAuthoritativeOrderTotals,
        createPendingPhonePeOrder,
        attachPhonePeSession,
        markInitiationFailed,
        syncPaymentStatus,
        getTransactionByMerchantId,
        getTransactionHistory,
    };
}

export const orderSyncService = createOrderSyncService();
