// src/app/actions/get-services.ts
import { Service } from "@/types";
import { API_ENDPOINTS } from "@/config/constants";
import { cachedJson } from '@/lib/offline-cache';

const getServicesByCategory = async (categoryName: string): Promise<Service[]> => {
    try {
        console.log('Fetching services for category:', categoryName);

        const data = await cachedJson(`${API_ENDPOINTS.SERVICES}?category=${encodeURIComponent(categoryName)}`);
        console.log('Services fetched successfully:', data.length, 'items');
        return data;
    } catch (error) {
        console.error('Error in getServicesByCategory:', error);
        throw error;
    }
};

export default getServicesByCategory;
