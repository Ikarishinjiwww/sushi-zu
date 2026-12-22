/** 構図 ichiran（番号つきの一覧）。いまは足場だけで、basho をそのまま出す */
import type { CompProps } from '../parts.tsx';
import { Basho } from './Basho.tsx';

export function Ichiran(props: CompProps) {
  return <Basho {...props} />;
}
