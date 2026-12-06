import express from 'express';
import { verifyToken } from '../middleware/auth';
import { paymentController } from '../controllers/paymentController';

const router = express.Router();

// Create PhonePe V2 Checkout Session
router.post('/phonepe/create', verifyToken, paymentController.createPhonePePayment);

// Server-side Verification & Order Synchronization
router.get('/phonepe/status/:merchantTransactionId', verifyToken, paymentController.getPhonePePaymentStatus);

// Server-to-Server Webhook Callback from PhonePe
router.post('/phonepe/webhook', paymentController.handlePhonePeWebhook);

// Transaction History (Customer own transactions or Admin all transactions)
router.get('/phonepe/transactions', verifyToken, paymentController.getTransactionHistory);

export default router;

