// src/app/actions/get-services-by-salon.ts
import { Service } from "@/types";
import { API_BASE_URL } from "@/config/constants";
import { cachedJson } from '@/lib/offline-cache';

const getServicesBySalon = async (salonId: string): Promise<Service[]> => {
    try {
        console.log('Fetching services for salon:', salonId);

        const data = await cachedJson(`${API_BASE_URL}/public/saloons/${salonId}/services`);
        console.log('Salon services fetched successfully:', data.length, 'items');
        console.log('First service sample:', JSON.stringify(data[0], null, 2));
        
        // Ensure each service has its saloonServices array populated
        // The API should return services with saloonServices included
        return data;
    } catch (error) {
        console.error('Error in getServicesBySalon:', error);
        throw error;
    }
};

export default getServicesBySalon;
