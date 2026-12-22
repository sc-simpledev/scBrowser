import { Plus } from 'lucide-react'
import { WORKSPACE_POPUP } from '@scbrowser/shared'
import { cx, IconButton } from '@scbrowser/ui'
import { useTabs } from '../state/tabs'

const POPUP_GAP = 8

/** One letter for each workspace. Right-click to rename one or switch its Focus Mode. */
export function WorkspaceBar({ direction, showAdd }: { direction: 'row' | 'column'; showAdd: boolean }) {
  const workspaces = useTabs((s) => s.workspaces)
  const active = useTabs((s) => s.activeWorkspace)
  const edit = (id: string | null, element: HTMLElement) => {
    const { left, top, bottom } = element.getBoundingClientRect()
    void window.scb.invoke('workspaces:edit', id, left, direction === 'row' ? top - WORKSPACE_POPUP.height - POPUP_GAP : bottom + POPUP_GAP)
  }
  if (!showAdd && workspaces.length < 2) return null

  // With one workspace a letter in a box says little, so across the foot it shows the name.
  const single = workspaces.length === 1 && direction === 'row' ? workspaces[0]! : null
  return (
    <div role="toolbar" aria-label="Workspaces" className={cx('sc-no-drag flex shrink-0 items-center gap-0.5', direction === 'column' && 'flex-col')}>
      {single && (
        <button
          type="button"
          aria-pressed
          title={`${single.name}. Right-click to rename it or set its Focus Mode`}
          onClick={() => void window.scb.invoke('workspaces:switch', single.id)}
          onContextMenu={(e) => edit(single.id, e.currentTarget)}
          className="flex h-9 max-w-32 min-w-0 items-center gap-2.5 rounded-md px-2.5 text-sm text-ink-nav transition-colors hover:bg-hover"
        >
          <span aria-hidden className={cx('size-2.5 shrink-0 rounded-xs', single.focus ? 'bg-accent' : 'bg-outline')} />
          <span className="truncate">{single.name}</span>
        </button>
      )}
      {!single && workspaces.map((workspace, index) => (
        <IconButton
          key={workspace.id}
          label={workspace.name}
          shortcut={index < 9 ? `Ctrl Alt ${index + 1}` : undefined}
          aria-pressed={workspace.id === active}
          className={cx('relative text-sm font-medium', workspace.id === active && 'aria-pressed:bg-page aria-pressed:text-ink')}
          onClick={() => void window.scb.invoke('workspaces:switch', workspace.id)}
          onContextMenu={(e) => edit(workspace.id, e.currentTarget)}
        >
          {[...workspace.name][0]?.toUpperCase()}
          {workspace.focus && <span aria-hidden className="absolute top-1 right-1 size-2 rounded-xs bg-accent" />}
        </IconButton>
      ))}
      {showAdd && (
        <IconButton label="New workspace" onClick={(e) => edit(null, e.currentTarget)}>
          <Plus size={16} />
        </IconButton>
      )}
    </div>
  )
}
