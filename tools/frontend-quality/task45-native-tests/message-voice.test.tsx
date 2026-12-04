import React from 'react'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
vi.mock('@/components',()=>({AppText:({children}:any)=><span>{children}</span>,Button:({title,onPress}:any)=><button onClick={onPress}>{title}</button>}))
import {VoiceComposer} from '../../../mobile/src/native/MessageVoice'
afterEach(cleanup)
it('records, previews, and discards a voice draft',async()=>{
 const onVoice=vi.fn()
 render(<VoiceComposer onVoice={onVoice} onRecording={()=>{}} onError={()=>{throw Error('recording failed')}}/>)
 fireEvent.click(screen.getByRole('button',{name:'Record voice'}))
 fireEvent.click(await screen.findByRole('button',{name:'Stop recording'}))
 await screen.findByText('Voice preview')
 expect(onVoice).toHaveBeenCalledWith(expect.objectContaining({uri:'file://voice.m4a'}))
 fireEvent.click(screen.getByRole('button',{name:'Discard voice'}))
 await waitFor(()=>expect(onVoice).toHaveBeenLastCalledWith(null))
})
