import { Category } from "@/types";
import { API_ENDPOINTS } from "@/config/constants";
import { cachedJson } from '@/lib/offline-cache';

const getCategories = async (): Promise<Category[]> => {
    try {
        console.log('Fetching categories from:', API_ENDPOINTS.CATEGORIES);

        const data = await cachedJson(API_ENDPOINTS.CATEGORIES);
        console.log('Categories fetched successfully:', data.length, 'items');
        return data;
    } catch (error) {
        console.error('Error in getCategories:', error);
        throw error;
    }
};

export default getCategories;
