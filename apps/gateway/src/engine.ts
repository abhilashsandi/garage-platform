import type { IncomingMessage, ServerResponse } from 'node:http';

/** What answers a request once the edge has let it through: Hive inside this process, or Apollo Router behind it. */
export interface Engine {
  handle(req: IncomingMessage, res: ServerResponse): unknown;
  /** True once there is a combined graph to answer from. */
  hasGraph(): boolean;
  /** Headers this engine needs on every answer, the edge's own refusals included. */
  decorate?(req: IncomingMessage, res: ServerResponse): void;
}
