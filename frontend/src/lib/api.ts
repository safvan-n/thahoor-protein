import { auth } from './firebase';

export function getApiBaseUrl(): string {
    const configured = import.meta.env.VITE_API_URL;
    if (configured && configured.trim() !== '') {
        return configured.trim().replace(/\/$/, '');
    }
    return import.meta.env.DEV ? 'http://localhost:5000' : '';
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
    const currentUser = auth.currentUser;
    if (!currentUser) {
        throw new Error('Please sign in to continue.');
    }
    const token = await currentUser.getIdToken();
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
    };
}

