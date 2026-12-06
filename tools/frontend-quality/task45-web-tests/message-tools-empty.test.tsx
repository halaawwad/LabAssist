import React from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('@/lib/messages', () => ({ people: [], useMessages: () => ({ chats: [], setChats: vi.fn() }) }))
vi.mock('@/lib/studentProfile', () => ({ useStudentProfile: () => ({ profile: { name: 'Student' } }) }))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: any) => open ? <div>{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
}))

import { MessageTools } from '../../../frontend/student/src/components/MessageTools'

it('renders safely before a real conversation exists in local preview state', () => {
  const props = { active: 'server-conversation', onClose: vi.fn(), forward: null, onNavigate: vi.fn() }
  const { rerender } = render(<MessageTools {...props} mode={null} />)
  rerender(<MessageTools {...props} mode="media" />)
  expect(screen.getByText('Media, files & links')).toBeTruthy()
})
