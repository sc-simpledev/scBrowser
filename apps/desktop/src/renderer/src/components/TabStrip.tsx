import { Plus, Search } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import { IconButton } from '@scbrowser/ui'
import { useApp } from '../state/app'
import { useTabs } from '../state/tabs'
import { Tab } from './Tab'
import { TabGroupHeader } from './TabGroupHeader'
import { tabKeys } from './tabKeys'
import { useOpenTabInView } from './useOpenTabInView'
import { WorkspaceBar } from './WorkspaceBar'

export function TabStrip() {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const folded = useApp((s) => s.settings.collapsedTabGroups)
  const list = useRef<HTMLDivElement>(null)
  useOpenTabInView(list, activeId, tabs.length)

  return (
    <div className="sc-drag sc-wco-inset relative z-10 flex h-(--sc-tabstrip-height) shrink-0 items-center pl-1.5">
      <div className="flex">
        <WorkspaceBar direction="row" showAdd={false} />
      </div>
      <div
        ref={list}
        role="tablist"
        aria-label="Tabs"
        onKeyDown={tabKeys(true)}
        onWheel={(e) => {
          if (e.deltaY !== 0 && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) e.currentTarget.scrollLeft += e.deltaY
        }}
        className="relative flex h-full min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none]"
      >
        {tabs.map((tab, index) => (
          <Fragment key={tab.id}>
            {tab.group && tab.group !== tabs[index - 1]?.group && <TabGroupHeader name={tab.group} tabs={tabs.filter((other) => other.group === tab.group)} layout="horizontal" />}
            {!(tab.group && folded.includes(tab.group) && tab.id !== activeId) && (
              <Tab
                tab={tab}
                index={index}
                active={tab.id === activeId}
                split={splitIds.includes(tab.id)}
                layout="horizontal"
                draggingId={draggingId}
                onDragState={setDraggingId}
              />
            )}
          </Fragment>
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton label="New tab" shortcut="Ctrl T" onClick={() => void window.scb.invoke('tabs:create')}>
          <Plus size={18} />
        </IconButton>
        <IconButton label="Search tabs" shortcut="Ctrl Shift E" onClick={() => void window.scb.invoke('tabs:search')}>
          <Search size={18} />
        </IconButton>
      </div>
      {/* Always leave a strip of empty space to drag the window by. */}
      <div className="min-w-12 flex-1" />
    </div>
  )
}
