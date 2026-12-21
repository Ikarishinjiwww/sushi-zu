/**
 * 切り抜きの Worker。読みこみ・画素の計算・書き出しはすべてここで行い、画面を止めない。
 * 仕事は来た順に 1 つずつ。
 */
import { createWorkerHandler, type Reply, type Request, Worksite } from './protocol.ts';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
};

const handle = createWorkerHandler(
  new Worksite(true),
  (msg: Reply, transfer) => scope.postMessage(msg, transfer),
  (beat) => scope.postMessage(beat, []),
);
scope.onmessage = (e) => handle(e.data);
