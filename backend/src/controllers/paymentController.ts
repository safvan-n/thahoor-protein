import type { Request, Response } from 'express';
import { getPhonePeConfig } from '../config/phonepe';
import type { AuthRequest } from '../middleware/auth';
import {
    PhonePeApiError,
    PhonePeService,
    phonepeService,
    type PhonePeWebhookBody,
} from '../services/phonepeService';
import {
    OrderValidationError,
    orderSyncService,
    type CheckoutItemInput,
    type CustomerDetailsInput,
} from '../services/orderSyncService';

export interface PaymentControllerDeps {
    phonepe: PhonePeService;
    orderSync: typeof orderSyncService;
    getConfig: typeof getPhonePeConfig;
}

export function createPaymentController(
    deps: PaymentControllerDeps = {
        phonepe: phonepeService,
        orderSync: orderSyncService,
        getConfig: getPhonePeConfig,
    }
) {
    const createPhonePePayment = async (req: AuthRequest, res: Response): Promise<void> => {
        try {
            const userEmail = String(req.user?.email || '').trim().toLowerCase();
            const userUid = String(req.user?.uid || '');

            if (!userEmail) {
                res.status(401).json({ message: 'Authenticated customer email is required.' });
                return;
            }

            const { items, customer, idempotencyKey } = req.body as {
                items?: CheckoutItemInput[];
                customer?: Partial<CustomerDetailsInput>;
                idempotencyKey?: string;
            };

            if (!customer?.name?.trim() || !customer?.phone?.trim()) {
                res.status(400).json({ message: 'Customer name and phone number are required.' });
                return;
            }

            if (!customer.address?.street?.trim() || !customer.address?.city?.trim() || !customer.address?.pincode) {
                res.status(400).json({ message: 'Complete delivery address and pincode are required.' });
                return;
            }

            const cleanPhone = customer.phone.replace(/\D/g, '');
            if (cleanPhone.length < 10) {
                res.status(400).json({ message: 'Valid 10-digit phone number is required.' });
                return;
            }

            const pending = await deps.orderSync.createPendingPhonePeOrder({
                customer: {
                    name: customer.name,
                    email: userEmail,
                    phone: cleanPhone.slice(-10),
                    uid: userUid,
                    address: {
                        street: customer.address.street,
                        city: customer.address.city,
                        pincode: customer.address.pincode,
                        landmark: customer.address.landmark || '',
                    },
                    location: customer.location || null,
                },
                items: items || [],
                idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.trim() : undefined,
            });

            if (pending.reused && pending.redirectUrl) {
                res.status(200).json({
                    reused: true,
                    orderDocId: pending.orderDocId,
                    orderId: pending.orderId,
                    merchantTransactionId: pending.merchantTransactionId,
                    amount: pending.totals.totalAmount,
                    redirectUrl: pending.redirectUrl,
                });
                return;
            }

            const config = deps.getConfig();
            const redirectUrl = `${config.frontendUrl}/payment/phonepe/status?merchantTransactionId=${encodeURIComponent(
                pending.merchantTransactionId
            )}`;

            try {
                const phonepeSession = await deps.phonepe.createCheckoutPayment({
                    merchantTransactionId: pending.merchantTransactionId,
                    amountPaise: pending.totals.amountPaise,
                    redirectUrl,
                    message: `Thahoor Protein Order ${pending.orderId}`,
                    expireAfter: 1200,
                    metaInfo: {
                        udf1: pending.orderDocId,
                        udf2: pending.orderId,
                        udf3: userEmail,
                    },
                });

                await deps.orderSync.attachPhonePeSession({
                    orderDocId: pending.orderDocId,
                    txDocId: pending.txDocId,
                    phonepeOrderId: phonepeSession.orderId,
                    redirectUrl: phonepeSession.redirectUrl,
                    expireAt: phonepeSession.expireAt,
                });

                res.status(201).json({
                    reused: false,
                    orderDocId: pending.orderDocId,
                    orderId: pending.orderId,
                    merchantTransactionId: pending.merchantTransactionId,
                    phonepeOrderId: phonepeSession.orderId,
                    amount: pending.totals.totalAmount,
                    expireAt: phonepeSession.expireAt,
                    redirectUrl: phonepeSession.redirectUrl,
                });
            } catch (gatewayError: any) {
                await deps.orderSync.markInitiationFailed(
                    pending.orderDocId,
                    pending.txDocId,
                    gatewayError?.message || 'PhonePe payment initiation failed'
                );
                throw gatewayError;
            }
        } catch (error: any) {
            if (error instanceof OrderValidationError) {
                res.status(error.statusCode).json({ message: error.message });
                return;
            }
            if (error instanceof PhonePeApiError) {
                console.error('PhonePe API Error (create):', error.statusCode, error.responseBody);
                res.status(502).json({
                    message: 'Unable to initiate PhonePe payment at the moment. Please try again.',
                });
                return;
            }
            console.error('Create PhonePe payment error:', error);
            res.status(500).json({ message: error?.message || 'Failed to create PhonePe payment.' });
        }
    };

    const getPhonePePaymentStatus = async (req: AuthRequest, res: Response): Promise<void> => {
        try {
            const merchantTransactionId = String(req.params.merchantTransactionId || '').trim();
            if (!merchantTransactionId) {
                res.status(400).json({ message: 'merchantTransactionId is required.' });
                return;
            }

            const tx = await deps.orderSync.getTransactionByMerchantId(merchantTransactionId);
            if (!tx) {
                res.status(404).json({ message: 'Payment transaction not found.' });
                return;
            }

            const isOwner = String(req.user?.email || '').toLowerCase() === tx.customerEmail;
            const isAdmin =
                req.user?.admin === true ||
                Boolean(process.env.ADMIN_EMAIL && req.user?.email === process.env.ADMIN_EMAIL);

            if (!isOwner && !isAdmin) {
                res.status(403).json({ message: 'Forbidden: You cannot view this payment status.' });
                return;
            }

            // Always verify server-to-server with PhonePe Status API
            const phonepeStatus = await deps.phonepe.getOrderStatus(merchantTransactionId);
            const syncResult = await deps.orderSync.syncPaymentStatus({
                merchantTransactionId,
                phonepeStatus,
                source: 'status_api',
            });

            res.status(200).json({
                success: syncResult.paymentStatus === 'COMPLETED',
                alreadyProcessed: syncResult.alreadyProcessed,
                paymentStatus: syncResult.paymentStatus,
                orderPaymentStatus: syncResult.orderPaymentStatus,
                orderDocId: syncResult.orderDocId,
                orderId: syncResult.orderId,
                merchantTransactionId: syncResult.merchantTransactionId,
                phonepeOrderId: syncResult.phonepeOrderId,
                phonepeTransactionId: syncResult.phonepeTransactionId,
                paymentMode: syncResult.paymentMode,
                amount: syncResult.amount,
                paidAt: syncResult.paidAt,
                order: syncResult.order,
            });
        } catch (error: any) {
            if (error instanceof OrderValidationError) {
                res.status(error.statusCode).json({ message: error.message });
                return;
            }
            if (error instanceof PhonePeApiError) {
                console.error('PhonePe API Error (status):', error.statusCode, error.responseBody);
                res.status(502).json({
                    message: 'Unable to verify payment status with PhonePe right now.',
                });
                return;
            }
            console.error('PhonePe status verification error:', error);
            res.status(500).json({ message: 'Error verifying PhonePe payment status.' });
        }
    };

    const handlePhonePeWebhook = async (req: Request, res: Response): Promise<void> => {
        try {
            const authHeader = req.headers.authorization;
            const isValid = deps.phonepe.verifyWebhookAuthorization(authHeader);

            if (!isValid) {
                console.warn('Rejected PhonePe webhook with invalid Authorization header.');
                res.status(401).json({ message: 'Unauthorized webhook request.' });
                return;
            }

            const body = (req.body || {}) as PhonePeWebhookBody;
            const payload = body.payload;

            if (!payload || !payload.merchantOrderId || !payload.state) {
                res.status(400).json({ message: 'Invalid PhonePe webhook payload.' });
                return;
            }

            const syncResult = await deps.orderSync.syncPaymentStatus({
                merchantTransactionId: payload.merchantOrderId,
                phonepeStatus: payload,
                source: 'webhook',
                eventName: body.event,
            });

            res.status(200).json({
                received: true,
                alreadyProcessed: syncResult.alreadyProcessed,
                merchantTransactionId: syncResult.merchantTransactionId,
                paymentStatus: syncResult.paymentStatus,
            });
        } catch (error: any) {
            if (error instanceof OrderValidationError) {
                res.status(error.statusCode).json({ message: error.message });
                return;
            }
            console.error('PhonePe webhook handling error:', error);
            res.status(500).json({ message: 'Webhook processing failed.' });
        }
    };

    const getTransactionHistory = async (req: AuthRequest, res: Response): Promise<void> => {
        try {
            const isAdmin =
                req.user?.admin === true ||
                Boolean(process.env.ADMIN_EMAIL && req.user?.email === process.env.ADMIN_EMAIL);

            const scope = req.query.scope === 'admin' && isAdmin;
            const transactions = await deps.orderSync.getTransactionHistory({
                customerEmail: req.user?.email,
                isAdmin: scope,
                limitCount: Number(req.query.limit) || 50,
            });

            res.json(transactions);
        } catch (error) {
            console.error('Fetch transaction history error:', error);
            res.status(500).json({ message: 'Failed to fetch transaction history.' });
        }
    };

    return {
        createPhonePePayment,
        getPhonePePaymentStatus,
        handlePhonePeWebhook,
        getTransactionHistory,
    };
}

export const paymentController = createPaymentController();

