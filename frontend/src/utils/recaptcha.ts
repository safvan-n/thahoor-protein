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
 * Tokens expire after 2 minutes.
 * 
 * @param action The user interaction action name (e.g. 'LOGIN', 'SIGNUP', 'CHECKOUT')
 * @returns Token string or null if unavailable
 */
export async function executeRecaptcha(action: string): Promise<string | null> {
    if (typeof window === 'undefined' || !window.grecaptcha?.enterprise) {
        console.warn('reCAPTCHA Enterprise script is not ready or not loaded.');
        return null;
    }

    return new Promise((resolve) => {
        try {
            window.grecaptcha!.enterprise.ready(async () => {
                try {
                    const token = await window.grecaptcha!.enterprise.execute(RECAPTCHA_SITE_KEY, { action });
                    resolve(token);
                } catch (error) {
                    console.error('reCAPTCHA enterprise execution failed:', error);
                    resolve(null);
                }
            });
        } catch (error) {
            console.error('reCAPTCHA enterprise ready failed:', error);
            resolve(null);
        }
    });
}

