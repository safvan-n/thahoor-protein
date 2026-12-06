import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Clock, Loader2, ArrowRight, RefreshCw, ShoppingBag, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { getApiBaseUrl } from '../lib/api';
import { useCartStore } from '../store/cartStore';
import { AuthModal } from '../components/auth/AuthModal';

interface VerificationResponse {
    success: boolean;
    alreadyProcessed?: boolean;
    paymentStatus: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
    orderPaymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
    orderId: string;
    orderDocId: string;
    merchantTransactionId: string;
    phonepeOrderId?: string;
    phonepeTransactionId?: string;
    paymentMode?: string;
    amount: number;
    paidAt?: string;
}

export function PhonePeStatus() {
    const [searchParams] = useSearchParams();
    const merchantTransactionId = searchParams.get('merchantTransactionId') || '';
    const clearCart = useCartStore((state) => state.clearCart);

    const [loading, setLoading] = useState(true);
    const [authReady, setAuthReady] = useState(false);
    const [requiresLogin, setRequiresLogin] = useState(false);
    const [showAuthModal, setShowAuthModal] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<VerificationResponse | null>(null);
    const pollCountRef = useRef(0);
    const cartClearedRef = useRef(false);

    const verifyPayment = useCallback(async () => {
        if (!merchantTransactionId) {
            setError('Missing transaction reference. Please check your order history.');
            setLoading(false);
            return;
        }

        const currentUser = auth.currentUser;
        if (!currentUser) {
            setRequiresLogin(true);
            setLoading(false);
            return;
        }

        setRequiresLogin(false);
        setLoading(true);
        setError('');

        try {
            const token = await currentUser.getIdToken();
            const response = await fetch(
                `${getApiBaseUrl()}/api/payments/phonepe/status/${encodeURIComponent(merchantTransactionId)}`,
                {
                    method: 'GET',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                    },
                }
            );

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.message || 'Unable to verify payment status.');
            }

            setResult(data as VerificationResponse);

            if (data.paymentStatus === 'COMPLETED' && !cartClearedRef.current) {
                clearCart();
                cartClearedRef.current = true;
            }
        } catch (err: any) {
            console.error('Payment verification failed:', err);
            setError(err?.message || 'Error verifying payment status.');
        } finally {
            setLoading(false);
        }
    }, [merchantTransactionId, clearCart]);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
            setAuthReady(true);
            if (firebaseUser) {
                setRequiresLogin(false);
                setShowAuthModal(false);
                verifyPayment();
            } else {
                setRequiresLogin(true);
                setLoading(false);
            }
        });

        return () => unsubscribe();
    }, [verifyPayment]);

    useEffect(() => {
        if (!authReady || requiresLogin || !result || result.paymentStatus !== 'PENDING') {
            return;
        }
        if (pollCountRef.current >= 6) {
            return;
        }

        const timer = window.setTimeout(() => {
            pollCountRef.current += 1;
            verifyPayment();
        }, 3000);

        return () => window.clearTimeout(timer);
    }, [authReady, requiresLogin, result, verifyPayment]);

    const status = result?.paymentStatus;

    return (
        <div className="min-h-[78vh] bg-[#fcfbfa] flex items-center justify-center px-4 py-12 pb-32">
            <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />

            <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-lg bg-white rounded-3xl border border-gray-100 shadow-xl p-6 sm:p-10 text-center"
            >
                {loading && !result ? (
                    <div className="py-10 space-y-4">
                        <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                            <Loader2 size={32} className="animate-spin" />
                        </div>
                        <h1 className="text-2xl font-serif font-black text-gray-900">
                            Verifying Payment...
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500 max-w-sm mx-auto">
                            Confirming your transaction securely with PhonePe. Please do not close this window.
                        </p>
                    </div>
                ) : requiresLogin ? (
                    <div className="py-6 space-y-5">
                        <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                            <ShieldCheck size={32} />
                        </div>
                        <h1 className="text-2xl font-serif font-black text-gray-900">
                            Sign In to Verify Payment
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500">
                            Please sign in with the account used for checkout to view your confirmed payment status.
                        </p>
                        <button
                            onClick={() => setShowAuthModal(true)}
                            className="w-full py-3.5 px-6 bg-primary text-white font-bold uppercase tracking-wider text-xs rounded-xl shadow-lg shadow-primary/20"
                        >
                            Sign In
                        </button>
                    </div>
                ) : error ? (
                    <div className="py-6 space-y-5">
                        <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                            <XCircle size={32} />
                        </div>
                        <h1 className="text-2xl font-serif font-black text-gray-900">
                            Verification Issue
                        </h1>
                        <p className="text-xs sm:text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl p-3">
                            {error}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-3 pt-2">
                            <button
                                onClick={verifyPayment}
                                className="flex-1 py-3.5 px-5 bg-primary text-white font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <RefreshCw size={14} />
                                <span>Retry Verification</span>
                            </button>
                            <Link
                                to="/cart"
                                className="flex-1 py-3.5 px-5 bg-gray-100 text-gray-700 font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <ShoppingBag size={14} />
                                <span>Back to Cart</span>
                            </Link>
                        </div>
                    </div>
                ) : status === 'COMPLETED' && result ? (
                    <div className="space-y-6">
                        <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                            <CheckCircle2 size={36} />
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-emerald-600 block mb-1">
                                Payment Confirmed
                            </span>
                            <h1 className="text-2xl sm:text-3xl font-serif font-black text-gray-900">
                                Order Placed Successfully
                            </h1>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Thank you! Your PhonePe payment has been verified and your fresh cuts are being prepared.
                            </p>
                        </div>

                        <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 text-left space-y-2.5 text-xs">
                            <div className="flex justify-between">
                                <span className="text-gray-500">Order ID</span>
                                <span className="font-bold text-gray-900">#{result.orderId}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-500">Amount Paid</span>
                                <span className="font-bold text-emerald-700">₹{Number(result.amount).toFixed(0)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-500">Merchant Txn ID</span>
                                <span className="font-mono text-[11px] text-gray-800">{result.merchantTransactionId}</span>
                            </div>
                            {result.phonepeTransactionId && (
                                <div className="flex justify-between">
                                    <span className="text-gray-500">PhonePe Txn ID</span>
                                    <span className="font-mono text-[11px] text-gray-800">{result.phonepeTransactionId}</span>
                                </div>
                            )}
                            {result.paymentMode && (
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Payment Mode</span>
                                    <span className="font-semibold text-gray-800">{result.paymentMode}</span>
                                </div>
                            )}
                        </div>

                        <div className="flex flex-col sm:flex-row gap-3">
                            <Link
                                to="/profile"
                                className="flex-1 py-3.5 px-5 bg-primary hover:bg-primary-dark text-white font-bold uppercase tracking-wider text-xs rounded-xl shadow-lg shadow-primary/20 flex items-center justify-center gap-2"
                            >
                                <span>Track My Order</span>
                                <ArrowRight size={14} />
                            </Link>
                            <Link
                                to="/shop"
                                className="flex-1 py-3.5 px-5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <span>Continue Shopping</span>
                            </Link>
                        </div>
                    </div>
                ) : status === 'PENDING' && result ? (
                    <div className="space-y-6">
                        <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                            <Clock size={34} />
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-amber-600 block mb-1">
                                Awaiting Confirmation
                            </span>
                            <h1 className="text-2xl sm:text-3xl font-serif font-black text-gray-900">
                                Payment Pending
                            </h1>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                PhonePe has not finalized this transaction yet. If money was debited, it will update automatically once settled.
                            </p>
                        </div>

                        <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 text-left space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className="text-gray-500">Order ID</span>
                                <span className="font-bold text-gray-900">#{result.orderId}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-500">Merchant Txn ID</span>
                                <span className="font-mono text-[11px] text-gray-800">{result.merchantTransactionId}</span>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-3">
                            <button
                                onClick={verifyPayment}
                                disabled={loading}
                                className="flex-1 py-3.5 px-5 bg-primary text-white font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
                            >
                                {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                                <span>Check Status Again</span>
                            </button>
                            <Link
                                to="/profile"
                                className="flex-1 py-3.5 px-5 bg-gray-100 text-gray-800 font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <span>View Orders</span>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-6">
                        <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                            <XCircle size={34} />
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-red-600 block mb-1">
                                {status === 'CANCELLED' ? 'Payment Cancelled' : 'Payment Failed'}
                            </span>
                            <h1 className="text-2xl sm:text-3xl font-serif font-black text-gray-900">
                                {status === 'CANCELLED' ? 'Transaction Cancelled' : 'Payment Was Not Completed'}
                            </h1>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                No order was confirmed. Your cart items are still saved so you can try again with PhonePe or Cash on Delivery.
                            </p>
                        </div>

                        {result && (
                            <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 text-left space-y-2 text-xs">
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Order Reference</span>
                                    <span className="font-bold text-gray-900">#{result.orderId}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-500">Merchant Txn ID</span>
                                    <span className="font-mono text-[11px] text-gray-800">{result.merchantTransactionId}</span>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3">
                            <Link
                                to="/cart"
                                className="flex-1 py-3.5 px-5 bg-primary text-white font-bold uppercase tracking-wider text-xs rounded-xl shadow-lg shadow-primary/20 flex items-center justify-center gap-2"
                            >
                                <ShoppingBag size={14} />
                                <span>Return to Cart & Retry</span>
                            </Link>
                            <Link
                                to="/profile"
                                className="flex-1 py-3.5 px-5 bg-gray-100 text-gray-800 font-bold uppercase tracking-wider text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <span>View Orders</span>
                            </Link>
                        </div>
                    </div>
                )}
            </motion.div>
        </div>
    );
}

