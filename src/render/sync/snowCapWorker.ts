// Builds snow shells off the main thread (`createSnowCapBuilder`): a house takes tens of milliseconds.
import { buildSnowCapRequest, type SnowCapRequest, type SnowCapResponse } from "./snowCapBuild.ts";

const scope = self as unknown as { onmessage(event: MessageEvent<SnowCapRequest>): void; postMessage(message: SnowCapResponse, transfer?: Transferable[]): void };
scope.onmessage = ({ data }) => {
  try {
    const built = buildSnowCapRequest(data);
    scope.postMessage(built, built.mesh ? [built.mesh.vertices.buffer as ArrayBuffer, built.mesh.indices.buffer as ArrayBuffer] : []);
  } catch (error) {
    scope.postMessage({ error: String(error) });
  }
};
