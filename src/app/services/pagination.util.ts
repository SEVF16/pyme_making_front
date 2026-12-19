import { unwrapApiResponse } from './base-api.service';

/**
 * Forma de paginación que esperan los componentes de POS y Órdenes de Compra.
 */
export interface PagedResult<T> {
  success: boolean;
  data: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

/**
 * Convierte cualquiera de las respuestas paginadas del backend a PagedResult.
 *
 * El backend responde (dentro del envoltorio { success, data }) con
 * PaginatedResponseDto: { result, hasNext, offset, limit, timestamp }.
 * Como no informa el total, se estima a partir de `hasNext` para que el
 * paginador del front pueda avanzar a la página siguiente.
 */
export function toPagedResult<T>(response: any, page: number = 1, limit: number = 10): PagedResult<T> {
  const payload = unwrapApiResponse<any>(response);

  // Ya viene con el formato esperado
  if (payload && Array.isArray(payload.data) && payload.pagination) {
    return { success: true, data: payload.data, pagination: payload.pagination };
  }

  const items: T[] = Array.isArray(payload)
    ? payload
    : (payload?.result ?? payload?.data ?? payload?.items ?? []);

  const pageSize = Number(payload?.limit) || limit;
  const currentPage = page > 0 ? page : 1;
  const hasNext = !!payload?.hasNext;
  const offset = (currentPage - 1) * pageSize;

  const total = typeof payload?.total === 'number'
    ? payload.total
    : offset + items.length + (hasNext ? 1 : 0);

  const totalPages = typeof payload?.totalPages === 'number'
    ? payload.totalPages
    : Math.max(currentPage + (hasNext ? 1 : 0), 1);

  return {
    success: true,
    data: items,
    pagination: { total, page: currentPage, limit: pageSize, totalPages }
  };
}
