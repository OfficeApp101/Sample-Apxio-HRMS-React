export interface ApiError {
  code: string;
  message: string;
  status?: number;
  fieldErrors?: Record<string, string>;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface PaginatedRequest {
  page: number;
  pageSize: number;
  query?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  filters?: Record<string, string>;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface EntityAuditMeta {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface AsyncMutationState<T = unknown> {
  loading: boolean;
  saving: boolean;
  error: ApiError | null;
  rollback?: () => void;
  lastData?: T;
}

export interface IAsyncEntityRepository<
  TEntity extends { id: string },
  TCreate = Omit<TEntity, 'id'>,
  TUpdate = Partial<TEntity>,
> {
  list(params?: Partial<PaginatedRequest>): Promise<ApiResult<PaginatedResult<TEntity>>>;
  getById(id: string): Promise<ApiResult<TEntity | null>>;
  create(payload: TCreate): Promise<ApiResult<TEntity>>;
  update(id: string, patch: TUpdate): Promise<ApiResult<TEntity>>;
  remove(id: string): Promise<ApiResult<{ id: string }>>;
}
