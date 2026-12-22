/**
 * 線の絵記号。24×24、ひとつの手で描いたように: 線の太さは既定 2.2、端と角はまるく、形は少しふっくら。
 * 色は currentColor。絵文字は使わない（Windows で形が変わるため）。
 */
import type { JSX } from 'preact';

export type IconName =
  | 'undo'
  | 'plus'
  | 'minus'
  | 'fit'
  | 'far'
  | 'camera'
  | 'heart'
  | 'heartFill'
  | 'close'
  | 'check'
  | 'chevronDown'
  | 'chevronRight'
  | 'chevronLeft'
  | 'flag'
  | 'clock'
  | 'grip'
  | 'link'
  | 'copy'
  | 'download'
  | 'sheet'
  | 'lock'
  | 'alert'
  | 'ask'
  | 'send'
  | 'image'
  | 'retry'
  | 'phone'
  | 'layout'
  | 'fan'
  | 'eye'
  | 'save'
  | 'people'
  | 'arrowBack'
  | 'rotate'
  | 'crop'
  | 'vote'
  | 'pointer'
  | 'upload'
  | 'pencil'
  | 'trash'
  | 'help'
  | 'compare'
  | 'menu'
  | 'sparkle'
  | 'arrowDown';

const P: Record<IconName, JSX.Element> = {
  undo: (
    <>
      <path d="M8.6 5.6 4.6 9.4l4 3.8" />
      <path d="M5 9.4h8.8a5.3 5.3 0 0 1 0 10.6H10" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  fit: (
    <>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      <rect x="8.5" y="9" width="7" height="6" rx="1" />
    </>
  ),
  far: (
    <>
      <circle cx="5.5" cy="6.5" r="2" />
      <path d="M5.5 10v5.5M3 21l2.5-5.5L8 21" />
      <rect x="14" y="4" width="7" height="9.5" rx="1" />
      <path d="M10 18h11M18.5 15.5 21 18l-2.5 2.5" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.4-2h5.6l1.4 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
      <circle cx="12" cy="12.8" r="3.4" />
    </>
  ),
  heart: <path d="M12 19.6c-.35 0-.7-.12-.98-.36C6.8 15.8 4 13.2 4 9.7 4 7.2 5.9 5.3 8.2 5.3c1.5 0 2.8.75 3.8 2 1-1.25 2.3-2 3.8-2 2.3 0 4.2 1.9 4.2 4.4 0 3.5-2.8 6.1-7.02 9.54-.28.24-.63.36-.98.36z" />,
  heartFill: <path d="M12 19.6c-.35 0-.7-.12-.98-.36C6.8 15.8 4 13.2 4 9.7 4 7.2 5.9 5.3 8.2 5.3c1.5 0 2.8.75 3.8 2 1-1.25 2.3-2 3.8-2 2.3 0 4.2 1.9 4.2 4.4 0 3.5-2.8 6.1-7.02 9.54-.28.24-.63.36-.98.36z" fill="currentColor" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  chevronDown: <path d="M6.5 9.5 12 15l5.5-5.5" />,
  chevronRight: <path d="M9.5 6.5 15 12l-5.5 5.5" />,
  chevronLeft: <path d="M14.5 6.5 9 12l5.5 5.5" />,
  flag: (
    <>
      <path d="M6 21V4" />
      <path d="M6 4.5c3-1.6 5 1.6 8 0s4 0 4 0v8s-1-1.6-4 0-5-1.6-8 0" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12.5" r="7.5" />
      <path d="M12 8.5v4.2l2.6 1.6M10 3h4" />
    </>
  ),
  grip: (
    <g fill="currentColor" stroke="none">
      <circle cx="9" cy="6.5" r="1.5" />
      <circle cx="15" cy="6.5" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="17.5" r="1.5" />
      <circle cx="15" cy="17.5" r="1.5" />
    </g>
  ),
  link: (
    <>
      <path d="M10.5 13.5a3.6 3.6 0 0 0 5.1 0l2.8-2.8a3.6 3.6 0 0 0-5.1-5.1l-1 1" />
      <path d="M13.5 10.5a3.6 3.6 0 0 0-5.1 0l-2.8 2.8a3.6 3.6 0 0 0 5.1 5.1l1-1" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  sheet: (
    <>
      <path d="M6.5 3.5h7.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M13.5 3.5V8.5h5M8.5 13h7M8.5 16.5h5" />
    </>
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  alert: (
    <>
      <path d="M10.6 4.6a1.6 1.6 0 0 1 2.8 0l7 12.4a1.6 1.6 0 0 1-1.4 2.4H5a1.6 1.6 0 0 1-1.4-2.4z" />
      <path d="M12 10v3.5" />
      <circle cx="12" cy="16.4" r=".6" fill="currentColor" />
    </>
  ),
  ask: (
    <>
      <path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8.5a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5v-3.5h-1A1.5 1.5 0 0 1 4 15V6.5A1.5 1.5 0 0 1 5.5 5z" />
      <path d="M8.5 9.5h7M8.5 12.5h4.5" />
    </>
  ),
  send: (
    <>
      <path d="M12 19V5.5M6.5 11 12 5.5 17.5 11" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.7" />
      <path d="m4.5 17 4.5-4.5 3.5 3.5 2.5-2.5 4.5 4.5" />
    </>
  ),
  retry: (
    <>
      <path d="M19 12a7 7 0 1 1-2.1-5" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.2" />
      <path d="M11 18h2" />
    </>
  ),
  layout: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.8" />
      <path d="M11 5v14M11 11.5h9" />
    </>
  ),
  fan: (
    <>
      <path d="M12 20 4.2 9.2a10 10 0 0 1 15.6 0z" />
      <path d="M12 20 8.6 6.4M12 20l3.4-13.6M12 20V5.8" />
    </>
  ),
  eye: (
    <>
      <path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  save: (
    <>
      <path d="M6 4h9.5L19 7.5V18.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-13A1.5 1.5 0 0 1 6.5 4z" />
      <path d="M8.5 4v4h6V4M8.5 20v-5.5h7V20" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="9" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 6.4a3 3 0 0 1 0 5.4M17 14.2a5.5 5.5 0 0 1 3.5 4.8" />
    </>
  ),
  arrowBack: <path d="M19 12H5.5M11 6 5 12l6 6" />,
  rotate: (
    <>
      <path d="M5 12a7 7 0 1 0 2.1-5" />
      <path d="M4.5 4.5v4h4" />
    </>
  ),
  crop: <path d="M7 3v12.5A1.5 1.5 0 0 0 8.5 17H21M3 7h12.5A1.5 1.5 0 0 1 17 8.5V21" />,
  vote: (
    <>
      <path d="M5 13.5h14V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" />
      <path d="M8 13.5 9.5 4h5L16 13.5M10 9l1.6 1.6L14.5 7.4" />
    </>
  ),
  pointer: <path d="M6 3.5 18.5 12l-5.6 1.3-2.8 5.4z" />,
  upload: (
    <>
      <path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9" />
      <path d="M5 19.5h14" />
    </>
  ),
  pencil: (
    <>
      <path d="M15.5 5.5l3 3L9 18l-4 1 1-4z" />
      <path d="M13.5 7.5l3 3" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M9.6 9.6a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.1-2.5 3.7" />
      <path d="M12 17.1v.1" stroke-width="2.8" />
    </>
  ),
  compare: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="3" />
      <path d="M12 3v18" />
      <path d="M3.5 8.4 12 5M3.5 14.6 12 11.2" opacity=".55" />
    </>
  ),
  menu: (
    <>
      <path d="M5 7h14M5 12h14M5 17h9" />
    </>
  ),
  sparkle: <path d="M12 3.5c.6 4.2 2.3 5.9 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5 4.2-.6 5.9-2.3 6.5-6.5zM18.5 15.5c.3 1.6.9 2.2 2.5 2.5-1.6.3-2.2.9-2.5 2.5-.3-1.6-.9-2.2-2.5-2.5 1.6-.3 2.2-.9 2.5-2.5z" />,
  arrowDown: <path d="M12 5v13.5M6.5 13l5.5 5.5 5.5-5.5" />,
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 7l.9 11.6A1.5 1.5 0 0 0 8.9 20h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v5.5M14 11v5.5" />
    </>
  ),
};

export interface IconProps {
  name: IconName;
  /** 大きさ（px）。既定 20 */
  size?: number;
  /** 線の太さ（24 の中で）。既定 2.2 */
  stroke?: number;
  class?: string;
  /** 読み上げる名前。無ければ飾りとして隠す */
  label?: string;
}

export function Icon({ name, size = 20, stroke = 2.2, class: cls, label }: IconProps) {
  return (
    <svg
      class={cls}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      focusable="false"
      style={{ flex: 'none', display: 'block' }}
    >
      {P[name]}
    </svg>
  );
}
