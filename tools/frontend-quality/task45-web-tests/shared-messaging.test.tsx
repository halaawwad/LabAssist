import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), account: vi.fn(async () => ({id:'self'})) }))
vi.mock('../../../shared/auth/web-session', () => ({webClient: () => client}))
vi.mock('../../../shared/messaging/realtime', () => ({MessagingRealtime: class { start() {} stop() {} subscribe() {} unsubscribe() {} typing() {} }}))
const client = {authorizedRequest:state.request,getCurrentAccount:state.account,getAccessToken:async ()=>'token'}
import { MessagingWeb } from '../../../shared/messaging/MessagingWeb'
beforeEach(()=>{
 state.request.mockReset()
 state.request.mockImplementation(async (path:string, method?:string) => {
  if(path==='/communication/conversations') return [{id:'chat',kind:'DIRECT',name:'',peerName:'Real Student',peerId:'peer',unread:1,lastMessage:'Hello'}]
  if(path==='/communication/direct/chat/messages' && !method) return [{id:'message',senderId:'peer',body:'Hello',createdAt:'2026-01-01',reactions:[],attachments:[],readByAccountIds:[]}]
  if(path==='/communication/conversations/chat/files') return []
  if(path==='/communication/conversations/chat/pins') return []
  if(path==='/communication/request-id') return {id:'request'}
  return {}
 })
})
afterEach(cleanup)
it('loads a real-account conversation and sends the equipment reminder draft',async()=>{
 render(<MessagingWeb env={{DEV:true}} initialConversation="chat" initialDraft="Please return the kit"/>)
 await screen.findByText('Hello',{selector:'div'})
 expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Please return the kit')
 fireEvent.click(screen.getByRole('button',{name:'Send',exact:true}))
 await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/direct/chat/messages','POST',{requestId:'request',body:'Please return the kit'}))
})
it('replies through the conversation API',async()=>{
 render(<MessagingWeb env={{DEV:true}} initialConversation="chat"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Reply'}))
 fireEvent.change(screen.getByLabelText('Message'),{target:{value:'Reply text'}})
 fireEvent.click(screen.getByRole('button',{name:'Send',exact:true}))
 await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/replies','POST',{requestId:'request',body:'Reply text',replyToId:'message'}))
})
it('finds a forwarding destination by name',async()=>{
 render(<MessagingWeb env={{DEV:true}} initialConversation="chat"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Forward'}))
 fireEvent.change(screen.getByLabelText('Find destination'),{target:{value:'Real Student'}})
 fireEvent.click(screen.getByRole('dialog',{name:'Forward message'}).querySelector('button')!)
 await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/conversations/chat/forwards','POST',{requestId:'request',sourceMessageId:'message'}))
})
it('loads pinned messages beyond the visible page',async()=>{
 const newer={id:'message',sequence:'10',senderId:'peer',body:'Hello',createdAt:'2026-01-01',reactions:[],attachments:[],readByAccountIds:[]}
 state.request.mockImplementation(async(path:string)=>{
  if(path==='/communication/conversations')return [{id:'chat',kind:'DIRECT',name:'',peerName:'Real Student',unread:0}]
  if(path==='/communication/direct/chat/messages')return [newer]
  if(path==='/communication/direct/chat/messages?before=10')return [{...newer,id:'old',sequence:'2',body:'Older pinned message'}]
  if(path==='/communication/conversations/chat/pins')return [{messageId:'old'}]
  if(path==='/communication/conversations/chat/files')return []
  return {}
 })
 render(<MessagingWeb env={{DEV:true}} initialConversation="chat"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Pinned messages'}))
 expect(await screen.findByText('Older pinned message')).toBeTruthy()
})
it('adds a group member selected by name',async()=>{
 state.request.mockImplementation(async(path:string)=>{
  if(path==='/communication/conversations')return [{id:'group',kind:'GROUP',name:'Team',peerName:null,unread:0}]
  if(path==='/communication/groups/group/messages'||path.endsWith('/files')||path.endsWith('/pins'))return []
  if(path==='/communication/groups/group/members')return []
  if(path.startsWith('/communication/users?'))return [{id:'user',fullName:'A Real Person',role:'STUDENT',accountNumber:'123'}]
  return {}
 })
 render(<MessagingWeb env={{DEV:true}} initialConversation="group"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Members'}))
 fireEvent.click(await screen.findByRole('button',{name:'Add member'}))
 fireEvent.change(screen.getByLabelText('Search members'),{target:{value:'Real'}})
 fireEvent.click(await screen.findByRole('button',{name:/Add A Real Person/}))
 await waitFor(()=>expect(state.request).toHaveBeenCalledWith('/communication/groups/group/members','POST',{accountId:'user'}))
})
