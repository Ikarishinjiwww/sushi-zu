/** 構図 koma（まんがのコマ）。いまは足場だけで、basho をそのまま出す */
import type { CompProps } from '../parts.tsx';
import { Basho } from './Basho.tsx';

export function Koma(props: CompProps) {
  return <Basho {...props} />;
}
