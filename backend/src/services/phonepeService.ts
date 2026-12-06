import crypto from 'crypto';
import { assertPhonePeConfigured, getPhonePeConfig, type PhonePeConfig } from '../config/phonepe';

export interface PhonePeOAuthResponse {
    access_token: string;
    encrypted_access_token?: string;
    expires_in?: number;
    issued_at?: number;
    expires_at?: number;
    session_expires_at?: number;
    token_type?: string;
}

export interface CreatePhonePePaymentInput {
    merchantTransactionId: string;
    amountPaise: number;
    redirectUrl: string;
    message?: string;
    expireAfter?: number;
    metaInfo?: Record<string, string>;
}

export interface CreatePhonePePaymentResponse {
    orderId: string;
    state: 'PENDING' | 'COMPLETED' | 'FAILED' | string;
    expireAt: number;
    redirectUrl: string;
}

export interface PhonePePaymentAttemptDetail {
    transactionId?: string;
    paymentMode?: string;
    timestamp?: number;
    amount?: number;
    state?: string;
    errorCode?: string;
    detailedErrorCode?: string;
}

export interface PhonePeOrderStatusResponse {
    orderId: string;
    merchantId?: string;
    merchantOrderId?: string;
    state: 'PENDING' | 'COMPLETED' | 'FAILED' | string;
    amount: number;
    payableAmount?: number;
    feeAmount?: number;
    expireAt?: number;
    metaInfo?: Record<string, string>;
    errorCode?: string;
    detailedErrorCode?: string;
    paymentDetails?: PhonePePaymentAttemptDetail[];
}

export interface PhonePeWebhookBody {
    event?: string;
    payload?: PhonePeOrderStatusResponse;
}

export class PhonePeApiError extends Error {
    public statusCode: number;
    public responseBody: unknown;

    constructor(message: string, statusCode: number, responseBody?: unknown) {
        super(message);
        this.name = 'PhonePeApiError';
        this.statusCode = statusCode;
        this.responseBody = responseBody;
    }
}

type FetchFn = typeof fetch;

interface CachedToken {
    accessToken: string;
    expiresAtMs: number;
    configKey: string;
}

export class PhonePeService {
    private tokenCache: CachedToken | null = null;
    private readonly fetchFn: FetchFn;
    private readonly configProvider: () => PhonePeConfig;

    constructor(fetchFn: FetchFn = fetch, configProvider: () => PhonePeConfig = getPhonePeConfig) {
        this.fetchFn = fetchFn;
        this.configProvider = configProvider;
    }

    public clearTokenCache(): void {
        this.tokenCache = null;
    }

    private normalizeExpiresAtMs(data: PhonePeOAuthResponse): number {
        if (typeof data.expires_at === 'number' && data.expires_at > 0) {
            return data.expires_at < 1e12 ? data.expires_at * 1000 : data.expires_at;
        }
        if (typeof data.expires_in === 'number' && data.expires_in > 0) {
            return Date.now() + data.expires_in * 1000;
        }
        // Fallback: 50 minutes
        return Date.now() + 50 * 60 * 1000;
    }

    public async getAccessToken(forceRefresh = false): Promise<string> {
        const config = this.configProvider();
        assertPhonePeConfigured(config);

        const configKey = `${config.env}:${config.clientId}:${config.clientVersion}`;

        if (
            !forceRefresh &&
            this.tokenCache &&
            this.tokenCache.configKey === configKey &&
            Date.now() < this.tokenCache.expiresAtMs - 60_000
        ) {
            return this.tokenCache.accessToken;
        }

        const params = new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            client_version: config.clientVersion,
            grant_type: 'client_credentials',
        });

        const response = await this.fetchFn(config.oauthUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
        });

        const rawText = await response.text();
        let parsed: PhonePeOAuthResponse | Record<string, unknown> = {};
        try {
            parsed = rawText ? JSON.parse(rawText) : {};
        } catch {
            parsed = { rawText };
        }

        if (!response.ok || !(parsed as PhonePeOAuthResponse).access_token) {
            throw new PhonePeApiError(
                'Failed to authenticate with PhonePe OAuth V2 API',
                response.status || 502,
                parsed
            );
        }

        const oauthData = parsed as PhonePeOAuthResponse;
        this.tokenCache = {
            accessToken: oauthData.access_token,
            expiresAtMs: this.normalizeExpiresAtMs(oauthData),
            configKey,
        };

        return oauthData.access_token;
    }

    private async requestWithAuth<T>(
        url: string,
        init: { method: 'GET' | 'POST'; body?: string }
    ): Promise<T> {
        let token = await this.getAccessToken(false);

        const execute = async (bearerToken: string) => {
            return this.fetchFn(url, {
                method: init.method,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `O-Bearer ${bearerToken}`,
                },
                body: init.body,
            });
        };

        let response = await execute(token);
        if (response.status === 401) {
            token = await this.getAccessToken(true);
            response = await execute(token);
        }

        const rawText = await response.text();
        let parsed: unknown = {};
        try {
            parsed = rawText ? JSON.parse(rawText) : {};
        } catch {
            parsed = { rawText };
        }

        if (!response.ok) {
            throw new PhonePeApiError(
                `PhonePe API request failed with status ${response.status}`,
                response.status,
                parsed
            );
        }

        return parsed as T;
    }

    public async createCheckoutPayment(
        input: CreatePhonePePaymentInput
    ): Promise<CreatePhonePePaymentResponse> {
        const config = this.configProvider();
        assertPhonePeConfigured(config);

        const payload = {
            merchantOrderId: input.merchantTransactionId,
            amount: input.amountPaise,
            expireAfter: input.expireAfter ?? 1200,
            metaInfo: input.metaInfo || {},
            paymentFlow: {
                type: 'PG_CHECKOUT',
                message: input.message || 'Thahoor Protein Order Payment',
                merchantUrls: {
                    redirectUrl: input.redirectUrl,
                },
            },
        };

        const data = await this.requestWithAuth<CreatePhonePePaymentResponse>(config.payUrl, {
            method: 'POST',
            body: JSON.stringify(payload),
        });

        if (!data.redirectUrl) {
            throw new PhonePeApiError('PhonePe response did not include redirectUrl', 502, data);
        }

        return data;
    }

    public async getOrderStatus(merchantTransactionId: string): Promise<PhonePeOrderStatusResponse> {
        const config = this.configProvider();
        assertPhonePeConfigured(config);

        const url = `${config.statusBaseUrl}/${encodeURIComponent(merchantTransactionId)}/status?details=true`;
        return this.requestWithAuth<PhonePeOrderStatusResponse>(url, {
            method: 'GET',
        });
    }

    /**
     * Verifies PhonePe API V2 webhook Authorization header:
     * Expected value is hex-encoded SHA-256 of `${username}:${password}`.
     */
    public verifyWebhookAuthorization(authHeader: string | undefined): boolean {
        const config = this.configProvider();
        if (!config.webhookUsername || !config.webhookPassword || !authHeader) {
            return false;
        }

        const expectedHex = crypto
            .createHash('sha256')
            .update(`${config.webhookUsername}:${config.webhookPassword}`)
            .digest('hex')
            .toLowerCase();

        const normalizedHeader = authHeader
            .trim()
            .replace(/^SHA256\s+/i, '')
            .replace(/^Bearer\s+/i, '')
            .toLowerCase();

        const expectedBuf = Buffer.from(expectedHex, 'utf8');
        const receivedBuf = Buffer.from(normalizedHeader, 'utf8');

        if (expectedBuf.length !== receivedBuf.length) {
            return false;
        }

        return crypto.timingSafeEqual(expectedBuf, receivedBuf);
    }
}

export const phonepeService = new PhonePeService();

