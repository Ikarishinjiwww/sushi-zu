/**
 * すしーず ポスター工房 — 画面の部品。
 * 使い方は README.md。CSS（tokens.css）はここで 1 回だけ読みこむ。
 */
import './tokens.css';

// 根・書体・層
export { UiRoot, type UiRootProps } from './UiRoot.tsx';
export { ensureUiFonts, UI_FONTS_HREF } from './fonts.ts';
export { cx, formatClock, motionReduced } from './util.ts';

// 絵
export { Icon, type IconName, type IconProps } from './art/icons.tsx';
export { Taisho, preloadTaisho } from './art/taisho.tsx';
export { Sushi, SushiSvg, sushiSrc, SUSHI_COLORS, type SushiProps } from './art/sushi.tsx';

// 基本の部品
export { Button, IconButton, type ButtonProps, type IconButtonProps } from './primitives/Button.tsx';
export { Segmented, Stepper, Slider, Switch, TextField, TextArea, countChars, snapStep } from './primitives/inputs.tsx';
export type { SegmentedProps, SegmentedOption, StepperProps, SliderProps, SwitchProps, TextFieldProps, TextAreaProps } from './primitives/inputs.tsx';
export { Chip, ChoiceTile, Badge, Swatch, SwatchRow, FontSampleCard } from './primitives/choices.tsx';
export type { ChipProps, ChoiceTileProps, BadgeProps, SwatchProps, SwatchRowProps, FontSampleCardProps } from './primitives/choices.tsx';
export { Card, LikeButton, type CardProps, type LikeButtonProps } from './primitives/card.tsx';
export { Avatar, AvatarStack, SushiCursor, type AvatarProps, type AvatarStackProps, type SushiCursorProps } from './primitives/avatar.tsx';
export { Popover, Tooltip, Dialog, Sheet, ToastStack } from './primitives/overlay.tsx';
export type { PopoverProps, TooltipProps, DialogProps, SheetProps, ToastItem, ToastStackProps } from './primitives/overlay.tsx';
export { placePopover, type Box, type Placement, type Side, type PlaceOptions } from './primitives/placement.ts';
export { Spinner, ProgressDots, EmptyState, EmptyPlate, type EmptyStateProps } from './primitives/feedback.tsx';
export { QRCard, qrPath, copyText, type QRCardProps } from './primitives/qr.tsx';

// この道具のための組み合わせ
export { MissionBar, RoomBar, TabBar, TAB_IDS, Timer, ConnectionDot, MemberList } from './composites/bar.tsx';
export type { MissionBarProps, TabBarProps, TabPerson, RoomBarProps, TimerProps, ConnectionState, MemberView, MemberListProps } from './composites/bar.tsx';
export { Plate, MISSION_PLATE, type PlateState } from './composites/plates.tsx';
export { PanelShell, PanelSection, RoomFrame, type PanelShellProps, type RoomFrameProps } from './composites/panel.tsx';
export { Stage, StageSheet, StageControls, TryBar, FitMeter, STAGE_RESERVE_VAR, STAGE_RESERVE_EVENT } from './composites/stage.tsx';
export type { StageProps, StageSheetProps, StageControlsProps, Distance, TryBarProps, FitMeterProps } from './composites/stage.tsx';
export { ThemeCard, VoteCard, PresetCard, LayoutSketch, MiniSheet } from './composites/cards.tsx';
export type { ThemeCardProps, VoteCardProps, PresetCardProps } from './composites/cards.tsx';
export { Lane, DRAG_ASSET, DRAG_OPTION, type LaneItem, type LaneProps } from './composites/lane.tsx';
export { AskBox, OptionCards, PartChoices } from './composites/ask.tsx';
export type { AskBoxProps, AskStatus, AskAttachment, OptionCardsProps, OptionView, PartChoicesProps, PartChoiceGroup } from './composites/ask.tsx';
export { Celebration, Confetti, type CelebrationProps } from './composites/celebrate.tsx';

// 画面（見本のデータで組んだ、静かな組み立て）
export { LandingScreen, JoinScreen, NAME_MAX, PromiseText, type LandingScreenProps, type JoinScreenProps } from './screens/entry.tsx';
export { PhoneHome, PhoneAdjust, PhoneSent, PhoneBar, PhoneSection, type PhoneHomeProps, type PhoneAdjustProps, type CutMode } from './screens/phone.tsx';
export { LobbyPanel, DaimokuPanel, NarabePanel, FuniPanel, SushiPanel, ShiagePanel, HostDrawer, type HostDrawerProps } from './screens/panels.tsx';

// 案内（いまやること・最初の 1 回だけのヒント・ステップのカード・使い方・みんなの♡・タッチの棚・向きの見こみ・授業前の準備）
export * from './guide/index.ts';
