import * as React from 'react'
import {
  IconCheckOutlineRegular,
  IconChecklistOutlineRegular,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
  IconClockOutlineRegular,
  IconCloseOutlineRegular,
  IconCodeOutlineRegular,
  IconCubeOutlineRegular,
  IconDownloadOutlineRegular,
  IconFolderOpenOutlineRegular,
  IconGitBranchOutlineRegular,
  IconHubOutlineRegular,
  IconLayersOutlineRegular,
  IconPauseOutlineRegular,
  IconPinOutlineRegular,
  IconRefreshOutlineRegular,
  IconRightUpOutlineRegular,
  IconSearchOutlineRegular,
  IconSkillOutlineRegular,
  IconSlidersTwoOutlineRegular,
  IconWarningOutlineRegular,
  IconWrapLinesOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'

const icons = {
  todo: IconChecklistOutlineRegular,
  tool: IconSlidersTwoOutlineRegular,
  skill: IconSkillOutlineRegular,
  grid: IconLayersOutlineRegular,
  store: IconHubOutlineRegular,
  pin: IconPinOutlineRegular,
  back: IconChevronLeftOutlineRegular,
  timer: IconClockOutlineRegular,
  refresh: IconRefreshOutlineRegular,
  folder: IconFolderOpenOutlineRegular,
  branch: IconGitBranchOutlineRegular,
  search: IconSearchOutlineRegular,
  check: IconCheckOutlineRegular,
  close: IconCloseOutlineRegular,
  arrow: IconChevronRightOutlineRegular,
  out: IconRightUpOutlineRegular,
  download: IconDownloadOutlineRegular,
  box: IconCubeOutlineRegular,
  type: IconWrapLinesOutlineRegular,
  braces: IconCodeOutlineRegular,
  warning: IconWarningOutlineRegular,
  layers: IconLayersOutlineRegular,
  pause: IconPauseOutlineRegular,
}

export function Icon({ name, size = 16, spin = false }) {
  const Glyph = Object.hasOwn(icons, name) ? icons[name] : icons.box
  return <Glyph size={size} className={spin ? 'ph-spin' : undefined} />
}

export function Artwork({ icon }) {
  return (
    <span className="ph-art">
      <Icon name={icon} size={24} />
    </span>
  )
}
