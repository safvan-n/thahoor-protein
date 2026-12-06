declare global {
    interface Window {
        grecaptcha?: {
            enterprise: {
                ready: (callback: () => void) => void;
                execute: (siteKey: string, options: { action: string }) => Promise<string>;
            };
        };
    }
}

export const RECAPTCHA_SITE_KEY = '6Lctyg0uAAAAAPwXiP5MMNrj5iVMNaqXe_ze5KNS';

/**
 * Executes Google reCAPTCHA Enterprise and retrieves an assessment token.
 * Tokens expire after 2 minutes. Includes a timeout guard so login/signup
 * never hangs if reCAPTCHA is blocked or slow to initialize.
 * 
 * @param action The user interaction action name (e.g. 'LOGIN', 'SIGNUP', 'CHECKOUT')
 * @returns Token string or null if unavailable/timed out
 */
export async function executeRecaptcha(action: string, timeoutMs = 1500): Promise<string | null> {
    if (typeof window === 'undefined' || !window.grecaptcha?.enterprise) {
        console.warn('reCAPTCHA Enterprise script is not ready or not loaded.');
        return null;
    }

    return new Promise((resolve) => {
        let settled = false;
        const finish = (token: string | null) => {
            if (!settled) {
                settled = true;
                window.clearTimeout(timer);
                resolve(token);
            }
        };

        const timer = window.setTimeout(() => {
            console.warn('reCAPTCHA Enterprise timed out; continuing.');
            finish(null);
        }, timeoutMs);

        try {
            window.grecaptcha!.enterprise.ready(async () => {
                try {
                    const token = await window.grecaptcha!.enterprise.execute(RECAPTCHA_SITE_KEY, { action });
                    finish(token);
                } catch (error) {
                    console.error('reCAPTCHA enterprise execution failed:', error);
                    finish(null);
                }
            });
        } catch (error) {
            console.error('reCAPTCHA enterprise ready failed:', error);
            finish(null);
        }
    });
}
