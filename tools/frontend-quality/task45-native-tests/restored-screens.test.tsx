import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ state:null as any, act:vi.fn(async()=>true), pick:vi.fn(), request:vi.fn(async(path:string)=>path==='/notifications'?[{id:'n',kind:'MEETING_CANCELLED',meetingId:'m',readAt:null}]:[]), params:{} as Record<string,string> }));
vi.mock('@/state/WorkspaceProvider', () => ({ useWorkspace:()=>({state:fixture.state,actorId:'me',act:fixture.act}) }));
vi.mock('@/i18n', () => ({ useLanguage:()=>({language:'en',dir:'ltr',isRTL:false,ltr:true,formatLongDate:(v:string)=>v}), directionStyle:()=>({}), directionOf:()=> 'ltr' }));
vi.mock('@/state/Preferences', () => ({ usePreferences:()=>({preferences:{}}) }));
vi.mock('@/features/auth/client', () => ({ authClient:{authorizedRequest:fixture.request} }));
vi.mock('@/features/shared/notificationInbox', () => ({ notificationsChanged:()=>{}, useUnreadNotifications:()=>0 }));
vi.mock('@/native/router', () => ({ router:{push:vi.fn(),back:vi.fn()} }));
vi.mock('@/lib/files', () => ({ persistPickedFile:async(uri:string)=>uri }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync:fixture.pick }));
vi.mock('expo-router', () => ({useLocalSearchParams:()=>fixture.params,usePathname:()=>'/native/student/messages',useFocusEffect:(fn:()=>void)=>React.useEffect(fn,[fn])}));
vi.mock('react-native-safe-area-context', () => ({SafeAreaView:({children}:any)=><div>{children}</div>}));
vi.mock('@react-native-community/datetimepicker', () => ({default:()=>null,DateTimePickerAndroid:{open:()=>{}}}));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync:vi.fn() }));
vi.mock('react-native-svg', () => new Proxy({}, {get:()=>({children}:any)=><span>{children}</span>}));
vi.mock('react-native', () => {
 const View=React.forwardRef<any,any>(({children}:any,ref)=><div ref={ref}>{children}</div>);
 const ScrollView=React.forwardRef<any,any>(({children}:any,ref)=>{React.useImperativeHandle(ref,()=>({scrollToEnd:()=>{},scrollTo:()=>{}}));return <div>{children}</div>});
 const Pressable=React.forwardRef<any,any>(({children,onPress,accessibilityLabel,disabled}:any,ref)=><button ref={ref} aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>{children}</button>);
 const TextInput=React.forwardRef<any,any>(({value,onChangeText,accessibilityLabel,placeholder}:any,ref)=><input ref={ref} value={value??''} aria-label={accessibilityLabel} placeholder={placeholder} onChange={e=>onChangeText?.(e.target.value)}/>);
 return {View,ScrollView,KeyboardAvoidingView:View,Pressable,TextInput,Text:({children}:any)=><span>{children}</span>,Image:()=>null,Modal:({visible,children}:any)=>visible?<div role="dialog">{children}</div>:null,StyleSheet:{create:(s:any)=>s,flatten:(s:any)=>Array.isArray(s)?Object.assign({},...s.filter(Boolean)):s,absoluteFillObject:{},hairlineWidth:1},Platform:{OS:'web',select:(x:any)=>x.web??x.default},useWindowDimensions:()=>({width:390,height:800}),AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,Linking:{openURL:vi.fn()},Alert:{alert:vi.fn()},BackHandler:{addEventListener:()=>({remove(){}})},Keyboard:{addListener:()=>({remove(){}}),dismiss(){}},ActivityIndicator:()=>null,Animated:{Value:class{},View,loop:()=>({start(){}}),sequence:()=>({}),timing:()=>({})}};
});
import { NativeMessages } from '../../../mobile/src/native/MessagesScreen';
import { StudentMeetingsPanel } from '../../../mobile/src/features/student/StudentMeetingsPanel';
import { LiveMessagingContext } from '../../../mobile/src/native/liveMessaging';
import { LiveMeetingsContext } from '../../../mobile/src/native/liveMeetings';

afterEach(()=>{cleanup();vi.clearAllMocks();fixture.params={}});
const actor={id:'me',name:'Actual Student',role:'student',email:''};
const peer={id:'peer',name:'Actual Supervisor',role:'supervisor',email:''};
const messaging:any={readOnly:false,typing:false,connected:true,muted:false,isGroup:false,members:[],editingId:null,pinned:()=>false,pinnedIds:[],edited:()=>false,deleted:()=>false,reactions:()=>[],react:vi.fn(),togglePin:vi.fn(),remove:vi.fn(),forward:vi.fn(),startEdit:()=>'',cancelEdit:()=>{},mute:vi.fn(),leave:vi.fn(),searchPeople:vi.fn(async()=>[]),addMember:vi.fn(),removeMember:vi.fn(),createGroup:vi.fn(),openFile:vi.fn(),imageSource:()=>({}),voice:null,voiceReady:false};
it('renders the restored API conversation and sends from its original composer',async()=>{
 fixture.state={users:[actor,peer],projects:[],threads:[{id:'chat',name:'Actual Supervisor',memberIds:['me','peer'],starredBy:[]}],messages:[{id:'m',threadId:'chat',senderId:'peer',body:'A real conversation',createdAt:'2026-01-01T12:00:00Z',seenBy:[],starredBy:[]}]};
 render(<LiveMessagingContext.Provider value={messaging}><NativeMessages embedded /></LiveMessagingContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:'Actual Supervisor'}));
 expect(await screen.findByText('A real conversation')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Actual Supervisor: A real conversation'}));
 fireEvent.click(screen.getByRole('button',{name:'Pin message'}));
 await waitFor(()=>expect(messaging.togglePin).toHaveBeenCalledWith('m'));
 fireEvent.click(screen.getByRole('button',{name:'Actual Supervisor: A real conversation'}));
 fireEvent.click(screen.getByRole('button',{name:'Reply'}));
 fireEvent.change(screen.getByLabelText('Message text'),{target:{value:'Testing reply'}});
 fireEvent.click(screen.getByRole('button',{name:/send message/i}));
 await waitFor(()=>expect(fixture.act).toHaveBeenCalledWith(expect.objectContaining({type:'message.send',body:'Testing reply',replyTo:'m'})));
});
it('selects multiple files, removes one, and renders each received attachment',async()=>{
 fixture.pick.mockResolvedValue({canceled:false,assets:[{uri:'file:a',name:'a.pdf',mimeType:'application/pdf',size:10},{uri:'file:b',name:'b.txt',mimeType:'text/plain',size:20}]});
 fixture.state={users:[actor,peer],projects:[],threads:[{id:'chat',name:'Actual Supervisor',memberIds:['me','peer'],starredBy:[]}],messages:[{id:'m',threadId:'chat',senderId:'peer',body:'Files',createdAt:'2026-01-01T12:00:00Z',seenBy:[],starredBy:[],attachments:[{uri:'live:chat:a',name:'received-a.pdf',mime:'application/pdf'},{uri:'live:chat:b',name:'received-b.txt',mime:'text/plain'}]}]};
 render(<LiveMessagingContext.Provider value={messaging}><NativeMessages embedded /></LiveMessagingContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:'Actual Supervisor'}));
 expect(screen.getByRole('button',{name:'received-a.pdf'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'received-b.txt'}));
 await waitFor(()=>expect(messaging.openFile).toHaveBeenCalledWith(expect.objectContaining({name:'received-b.txt'})));
 fireEvent.click(screen.getByRole('button',{name:'Conversation details'}));
 expect(screen.getAllByText('received-a.pdf').length).toBeGreaterThan(1);
 expect(screen.getAllByText('received-b.txt').length).toBeGreaterThan(1);
 fireEvent.click(screen.getByRole('button',{name:'Close conversation details'}));
 fireEvent.click(screen.getByRole('button',{name:'Attach a file'}));
 fireEvent.click(screen.getByRole('button',{name:'File'}));
 await screen.findByText('a.pdf');
 expect(screen.getByText('b.txt')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Remove attachment: a.pdf'}));
 expect(screen.queryByText('a.pdf')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Send message'}));
 await waitFor(()=>expect(fixture.act).toHaveBeenCalledWith(expect.objectContaining({type:'message.send',attachments:[expect.objectContaining({name:'b.txt'})]})));
});
it('rejects oversized files and selections exceeding the message limit',async()=>{
 fixture.state={users:[actor,peer],projects:[],threads:[{id:'chat',name:'Actual Supervisor',memberIds:['me','peer'],starredBy:[]}],messages:[]};
 fixture.pick.mockResolvedValueOnce({canceled:false,assets:[{uri:'big',name:'big.pdf',mimeType:'application/pdf',size:25*1024*1024+1}]})
   .mockResolvedValueOnce({canceled:false,assets:Array.from({length:11},(_,i)=>({uri:`f${i}`,name:`${i}.txt`,mimeType:'text/plain',size:1}))});
 render(<LiveMessagingContext.Provider value={messaging}><NativeMessages embedded /></LiveMessagingContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:'Actual Supervisor'}));
 for(let i=0;i<2;i++) {
  fireEvent.click(screen.getByRole('button',{name:'Attach a file'}));
  fireEvent.click(screen.getByRole('button',{name:'File'}));
  await screen.findByText('Could not attach the file. Please try again.');
 }
 expect(screen.queryByText('big.pdf')).toBeNull();
 expect(fixture.act.mock.calls.some((c:any[])=>c[0].type==='message.send')).toBe(false);
});
it.each(['student','supervisor'] as const)('renders %s meeting filters and marks only the visible cancellation',async(role)=>{
 fixture.state={users:[{...actor,role},peer],projects:[{id:'p',title:'Project',studentIds:['me'],supervisorIds:['peer']}],meetings:[{id:'m',title:'Cancelled review',date:'2099-01-01',time:'10:00',duration:60,creatorId:'peer',inviteeIds:['me'],cancelled:true,location:'Lab',agenda:'',responses:{}}]};
 const live:any={unread:{all:1,upcoming:0,invitations:0,requests:0,past:0,cancelled:1},loading:false,error:'',notes:()=>[],addNote:vi.fn(),deleteNote:vi.fn(),cancel:vi.fn(),openChat:vi.fn(),typeLabel:()=>''};
 render(<LiveMeetingsContext.Provider value={live}><StudentMeetingsPanel /></LiveMeetingsContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:/Cancelled/}));
 expect(await screen.findByText('Cancelled review')).toBeTruthy();
 await waitFor(()=>expect(fixture.request).toHaveBeenCalledWith('/notifications/n/read','POST'));
 fireEvent.click(screen.getByRole('button',{name:'View Cancelled review'}));
 expect(await screen.findByText('Participants')).toBeTruthy();
});
it('keeps the persisted meeting type independent of the location while editing', async () => {
 fixture.state={users:[{...actor,role:'supervisor'},peer],projects:[{id:'p',title:'Project',studentIds:['peer'],supervisorIds:['me']}],meetings:[{id:'m',title:'Workshop review',date:'2099-01-01',time:'16:00',duration:60,creatorId:'me',inviteeIds:['peer'],cancelled:false,location:'Room 42',venueType:'WORKSHOP',workshopAccessNotice:true,agenda:'',responses:{}}]};
 const live:any={unread:{all:0,upcoming:0,invitations:0,requests:0,past:0,cancelled:0},loading:false,error:'',notes:()=>[],addNote:vi.fn(),deleteNote:vi.fn(),cancel:vi.fn(),openChat:vi.fn(),typeLabel:()=>''};
 render(<LiveMeetingsContext.Provider value={live}><StudentMeetingsPanel /></LiveMeetingsContext.Provider>);
 fireEvent.click(await screen.findByRole('button',{name:'View Workshop review'}));
 fireEvent.click(screen.getByRole('button',{name:'Edit'}));
 expect(screen.getByText(/Workshop Access Notice/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Online'}));
 expect(screen.queryByText(/Workshop Access Notice/)).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Workshop'}));
 expect(screen.getByText(/Workshop Access Notice/)).toBeTruthy();
});
it('opens a self conversation and invokes its message star action', async () => {
 fixture.state={users:[actor],projects:[],threads:[{id:'self-chat',name:'Actual Student',memberIds:['me'],starredBy:[]}],messages:[{id:'mine',threadId:'self-chat',senderId:'me',body:'Private note',createdAt:'2026-01-01T12:00:00Z',seenBy:[],starredBy:[]}]};
 render(<LiveMessagingContext.Provider value={messaging}><NativeMessages embedded /></LiveMessagingContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:/Actual Student/}));
 expect(await screen.findByText('Private note')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:"You: Private note"}));
 fireEvent.click(screen.getByRole('button',{name:'Star message'}));
 await waitFor(()=>expect(fixture.act).toHaveBeenCalledWith({type:'message.star',id:'mine'}));
});
