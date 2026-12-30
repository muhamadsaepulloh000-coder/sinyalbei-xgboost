import assert from "node:assert/strict";
import test from "node:test";
import {
  beginResourceRequest,
  failResourceRequest,
  initialResourceState,
  succeedResourceRequest,
} from "../../src/resource-state.ts";

test("resource state represents first load and a recoverable failure", () => {
  const initial = initialResourceState<string>();
  assert.deepEqual(initial, { data: null, loading: false, error: null });

  const loading = beginResourceRequest(initial);
  assert.equal(loading.loading, true);
  assert.equal(loading.error, null);

  const failed = failResourceRequest(loading, "Server tidak tersedia.");
  assert.deepEqual(failed, {
    data: null,
    loading: false,
    error: "Server tidak tersedia.",
  });
});

test("failed refresh keeps the last successful data and a later retry recovers", () => {
  const loaded = succeedResourceRequest(
    beginResourceRequest(initialResourceState<string>()),
    "data lama",
  );
  const failedRefresh = failResourceRequest(
    beginResourceRequest(loaded),
    "Koneksi terputus.",
  );

  assert.deepEqual(failedRefresh, {
    data: "data lama",
    loading: false,
    error: "Koneksi terputus.",
  });

  const recovered = succeedResourceRequest(
    beginResourceRequest(failedRefresh),
    "data terbaru",
  );
  assert.deepEqual(recovered, {
    data: "data terbaru",
    loading: false,
    error: null,
  });
});
