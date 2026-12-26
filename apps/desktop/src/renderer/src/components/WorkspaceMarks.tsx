import { ChevronDown } from 'lucide-react'
import { cx, Tooltip } from '@scbrowser/ui'
import { besideTab } from '../state/tabDrag'
import { useTabs } from '../state/tabs'
import { useTabDrop } from '../state/useTabDrop'

/** The open workspace's name, which opens the menu of them all. */
export function WorkspaceName() {
  const workspace = useTabs((s) => s.workspaces.find((one) => one.id === s.activeWorkspace))
  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-label={`${workspace?.name ?? 'Workspace'}: switch, edit or add a workspace`}
      onClick={(e) => {
        const { left, bottom } = e.currentTarget.getBoundingClientRect()
        void window.scb.invoke('workspaces:menu', left, bottom + 4)
      }}
      onContextMenu={(e) => {
        const { left, bottom } = e.currentTarget.getBoundingClientRect()
        void window.scb.invoke('workspaces:menu', left, bottom + 4)
      }}
      className="flex h-9 min-w-0 items-center gap-1.5 rounded-md px-2.5 text-left text-md font-semibold transition-colors hover:bg-hover"
    >
      <span className="truncate">{workspace?.name}</span>
      {workspace?.focus && <span aria-label="Focus Mode is on here" role="img" className="size-2 shrink-0 rounded-xs bg-accent" />}
      <ChevronDown aria-hidden size={14} className="shrink-0 text-ink-2" />
    </button>
  )
}

/** One of the workspaces, as a mark. A tab dropped on it moves there. */
function WorkspaceMark({ id, name, index, open, across }: { id: string; name: string; index: number; open: boolean; across: boolean }) {
  const { over, dragging, drops } = useTabDrop((tab) => {
    if (open) return
    // Dragging a tab opened it, so the one that was open before is gone back to first.
    const before = besideTab(tab.id)
    if (before !== null) void window.scb.invoke('tabs:activate', before)
    void window.scb.invoke('tabs:to-workspace', tab.id, id)
  })
  return (
    <Tooltip label={name} shortcut={index < 9 ? `Ctrl Alt ${index + 1}` : undefined}>
      <button
        type="button"
        aria-label={name}
        aria-pressed={open}
        {...drops}
        onClick={() => void window.scb.invoke('workspaces:switch', id)}
        onContextMenu={(e) => {
          const { left, top, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('workspaces:edit', id, left, across ? bottom + 8 : top - 8)
        }}
        className="group/mark grid h-6 place-items-center rounded-sm px-1.5"
      >
        <span
          aria-hidden
          className={cx(
            'block h-2 rounded-xs transition-[width,background-color] duration-(--sc-duration-slow)',
            open ? 'w-5 bg-accent' : over ? 'w-5 bg-accent' : dragging ? 'w-3 bg-ink-nav' : 'w-2 bg-outline group-hover/mark:bg-ink-nav'
          )}
        />
      </button>
    </Tooltip>
  )
}

/** A mark for each workspace once there's more than one. `across` is along the window's top, where the box to edit one opens below. */
export function WorkspaceMarks({ className, across = false }: { className?: string; across?: boolean }) {
  const workspaces = useTabs((s) => s.workspaces)
  const active = useTabs((s) => s.activeWorkspace)
  if (workspaces.length < 2) return null
  return (
    <div role="toolbar" aria-label="Workspaces" className={cx('flex shrink-0 items-center justify-center', className)}>
      {workspaces.map(({ id, name }, index) => (
        <WorkspaceMark key={id} id={id} name={name} index={index} open={id === active} across={across} />
      ))}
    </div>
  )
}
