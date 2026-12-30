export interface ResourceState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

export function initialResourceState<T>(): ResourceState<T> {
  return { data: null, loading: false, error: null };
}

export function beginResourceRequest<T>(state: ResourceState<T>): ResourceState<T> {
  return { ...state, loading: true, error: null };
}

export function succeedResourceRequest<T>(
  _state: ResourceState<T>,
  data: T,
): ResourceState<T> {
  return { data, loading: false, error: null };
}

export function failResourceRequest<T>(
  state: ResourceState<T>,
  error: string,
): ResourceState<T> {
  return { ...state, loading: false, error };
}
