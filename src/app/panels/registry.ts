/**
 * ミッション → パネル。部屋の画面は、ここだけを見てパネルを出す。
 * それぞれのパネルは src/app/panels/<名前>/index.tsx が default export する（形は contracts/app.ts の PanelComponent）。
 */
import type { PanelComponent } from '../../contracts/app.ts';
import type { MissionId } from '../../contracts/room.ts';
import lobby from './lobby/index.tsx';
import daimoku from './daimoku/index.tsx';
import narabe from './narabe/index.tsx';
import funiki from './funiki/index.tsx';
import sushi from './sushi/index.tsx';
import shiage from './shiage/index.tsx';

// 作り直し 2: 'lobby' は「やること」のタブ（DESIGN 15 章）
export const PANELS: Record<MissionId, PanelComponent> = { lobby, daimoku, narabe, funiki, sushi, shiage };
