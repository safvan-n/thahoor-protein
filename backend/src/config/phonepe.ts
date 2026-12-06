export type PhonePeEnv = 'sandbox' | 'production';

export interface PhonePeConfig {
    env: PhonePeEnv;
    clientId: string;
    clientSecret: string;
    clientVersion: string;
    webhookUsername: string;
    webhookPassword: string;
    frontendUrl: string;
    oauthUrl: string;
    payUrl: string;
    statusBaseUrl: string;
}

const PHONEPE_URLS: Record<PhonePeEnv, { oauthUrl: string; payUrl: string; statusBaseUrl: string }> = {
    sandbox: {
        oauthUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
        payUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay',
        statusBaseUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/order',
    },
    production: {
        oauthUrl: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
        payUrl: 'https://api.phonepe.com/apis/pg/checkout/v2/pay',
        statusBaseUrl: 'https://api.phonepe.com/apis/pg/checkout/v2/order',
    },
};

export function getPhonePeConfig(): PhonePeConfig {
    const rawEnv = (process.env.PHONEPE_ENV || 'sandbox').trim().toLowerCase();
    const env: PhonePeEnv = rawEnv === 'production' ? 'production' : 'sandbox';
    const urls = PHONEPE_URLS[env];

    return {
        env,
        clientId: (process.env.PHONEPE_CLIENT_ID || '').trim(),
        clientSecret: (process.env.PHONEPE_CLIENT_SECRET || '').trim(),
        clientVersion: (process.env.PHONEPE_CLIENT_VERSION || '1').trim(),
        webhookUsername: (process.env.PHONEPE_WEBHOOK_USERNAME || '').trim(),
        webhookPassword: (process.env.PHONEPE_WEBHOOK_PASSWORD || '').trim(),
        frontendUrl: (process.env.FRONTEND_URL || 'https://thahoorprotein.in').trim().replace(/\/$/, ''),
        oauthUrl: urls.oauthUrl,
        payUrl: urls.payUrl,
        statusBaseUrl: urls.statusBaseUrl,
    };
}

export function assertPhonePeConfigured(config: PhonePeConfig): void {
    if (!config.clientId || !config.clientSecret || !config.clientVersion) {
        throw new Error(
            'PhonePe gateway is not configured. Missing PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET, or PHONEPE_CLIENT_VERSION.'
        );
    }
}

