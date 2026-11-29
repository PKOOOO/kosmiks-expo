import { Salon } from '@/types/salon';
import { API_ENDPOINTS } from '@/config/constants';
import { cachedJson } from '@/lib/offline-cache';

export interface MapSalonRequest {
  lat?: number;
  lng?: number;
  radius?: number;
}

export default async function getSaloonsMap(params?: MapSalonRequest): Promise<Salon[]> {
  try {
    let url = API_ENDPOINTS.SALONS_MAP;

    if (params) {
      const queryParams = new URLSearchParams();
      if (params.lat) queryParams.append('lat', params.lat.toString());
      if (params.lng) queryParams.append('lng', params.lng.toString());
      if (params.radius) queryParams.append('radius', params.radius.toString());

      if (queryParams.toString()) {
        url += `?${queryParams.toString()}`;
      }
    }

    console.log('Fetching salons from:', url);
    console.log('Map salons endpoint:', API_ENDPOINTS.SALONS_MAP);

    let data: Salon[];
    try {
      data = await cachedJson<Salon[]>(url);
    } catch (error) {
      // Offline at a new position there is no saved "nearby" list: fall back
      // to the saved list of all salons.
      if (!params) throw error;
      return await cachedJson<Salon[]>(API_ENDPOINTS.SALONS_MAP);
    }
    console.log('Salons fetched successfully:', data.length, 'items');

    // If no salons found nearby, try to get all salons without location filter
    if (data.length === 0 && params) {
      console.log('No nearby salons found, fetching all salons...');
      const allSalonsUrl = API_ENDPOINTS.SALONS_MAP;
      const allData = await cachedJson(allSalonsUrl);
      console.log('All salons fetched:', allData.length, 'items');
      return allData;
    }

    return data;
  } catch (error) {
    console.error('Error fetching salons for map:', error);
    throw error;
  }
}
