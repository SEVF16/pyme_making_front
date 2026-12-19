// warehouses.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { BaseApiService } from '../base-api.service';
import { HeadersService } from '../headers.service';
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  Warehouse,
} from '../../interfaces/inventory.interfaces';

/**
 * Bodegas - WarehouseController (backend /warehouses)
 *
 *  POST   /warehouses                  crear
 *  GET    /warehouses                  todas (activas e inactivas)
 *  GET    /warehouses/active           solo activas
 *  GET    /warehouses/default          bodega por defecto
 *  GET    /warehouses/:id              detalle
 *  PUT    /warehouses/:id              actualizar (el código no se edita)
 *  PUT    /warehouses/:id/activate     activar
 *  PUT    /warehouses/:id/deactivate   desactivar (no permitido para la por defecto)
 *  PUT    /warehouses/:id/set-default  marcar como por defecto
 *  DELETE /warehouses/:id              eliminación lógica
 */
@Injectable({
  providedIn: 'root'
})
export class WarehousesService extends BaseApiService {
  private readonly endpoint = 'warehouses';

  constructor(
    override http: HttpClient,
    override headersService: HeadersService
  ) {
    super(http, headersService);
  }

  getAll(): Observable<Warehouse[]> {
    return this.getData<Warehouse[]>(this.endpoint).pipe(map(list => this.sort(list)));
  }

  getActive(): Observable<Warehouse[]> {
    return this.getData<Warehouse[]>(`${this.endpoint}/active`).pipe(map(list => this.sort(list)));
  }

  getDefault(): Observable<Warehouse | null> {
    return this.getData<Warehouse | null>(`${this.endpoint}/default`);
  }

  getById(id: string): Observable<Warehouse> {
    return this.getData<Warehouse>(`${this.endpoint}/${id}`);
  }

  create(dto: CreateWarehouseDto): Observable<Warehouse> {
    return this.postData<Warehouse>(this.endpoint, this.clean(dto));
  }

  update(id: string, dto: UpdateWarehouseDto): Observable<Warehouse> {
    return this.putData<Warehouse>(`${this.endpoint}/${id}`, this.clean(dto));
  }

  activate(id: string): Observable<Warehouse> {
    return this.putData<Warehouse>(`${this.endpoint}/${id}/activate`, {});
  }

  deactivate(id: string): Observable<Warehouse> {
    return this.putData<Warehouse>(`${this.endpoint}/${id}/deactivate`, {});
  }

  setDefault(id: string): Observable<Warehouse> {
    return this.putData<Warehouse>(`${this.endpoint}/${id}/set-default`, {});
  }

  remove(id: string): Observable<{ message: string }> {
    return this.deleteData<{ message: string }>(`${this.endpoint}/${id}`);
  }

  /** Por defecto primero, luego activas, luego por nombre */
  private sort(list: Warehouse[] | null | undefined): Warehouse[] {
    return [...(list || [])].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return (a.name || '').localeCompare(b.name || '', 'es');
    });
  }

  /** El backend usa forbidNonWhitelisted: no enviar strings vacíos ni campos nulos */
  private clean<T extends object>(dto: T): Partial<T> {
    const result: any = {};
    Object.entries(dto).forEach(([key, value]) => {
      if (value === null || value === undefined) return;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return;
        result[key] = trimmed;
        return;
      }
      result[key] = value;
    });
    return result;
  }
}
