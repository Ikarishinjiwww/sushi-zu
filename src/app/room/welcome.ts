/** はじめのカードを閉じた（または前に見た）。ホストのメンバーの窓は、これを待ってから開く */
import { signal } from '@preact/signals';

export const welcomeDone = signal(false);
