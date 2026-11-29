// src/app/actions/get-bookings.ts
import { Booking } from "@/types";
import { API_ENDPOINTS } from "@/config/constants";
import { apiFetch, ApiError } from '@/lib/api';
import { cachedJson } from '@/lib/offline-cache';

const adminApiKey = process.env.EXPO_PUBLIC_ADMIN_API_KEY || '';

export const getBookings = async (authToken?: string, userId?: string, userEmail?: string): Promise<Booking[]> => {
    try {
        const headers: Record<string, string> = {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        };

        // Bearer satisfies middleware; X-User-Token carries the actual user identity.
        if (adminApiKey) {
            headers['Authorization'] = `Bearer ${adminApiKey}`;
        }
        if (authToken) {
            headers['X-User-Token'] = authToken;
        }

        // Build URL with user ID and/or email query parameters if provided
        let url = API_ENDPOINTS.BOOKINGS;
        const params: string[] = [];
        if (userId) params.push(`userId=${encodeURIComponent(userId)}`);
        if (userEmail) params.push(`email=${encodeURIComponent(userEmail)}`);
        if (params.length > 0) {
            url += `?${params.join('&')}`;
        }

        // Personal data: saved under this user only, wiped on sign-out.
        // Without a user there is nothing personal to show, so nothing is saved.
        const data: Booking[] = userId
            ? await cachedJson<Booking[]>(url, { headers }, { userId })
            : await (async () => {
                const res = await apiFetch(url, { method: 'GET', headers });
                if (!res.ok) throw ApiError.http(res.status);
                return res.json();
            })();

        // If backend doesn't filter by user, filter on frontend as fallback
        if (userId && data.length > 0) {
            let filteredData = data.filter((booking: Booking) => booking.userId === userId);
            if (filteredData.length === 0 && userEmail) {
                // Try alternative matching - check if any booking has matching email
                filteredData = data.filter((booking: Booking) => booking.customerEmail === userEmail);
            }
            return filteredData;
        }

        return data;
    } catch (error) {
        console.error('Error in getBookings:', error);
        throw error;
    }
};

export default getBookings;
