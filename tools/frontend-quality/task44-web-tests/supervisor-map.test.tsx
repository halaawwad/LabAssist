// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ navigate: vi.fn(), api: true, photo: null as string | null, language: 'en', search: '', projects: [] as any[] }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => state.api, webClient: () => ({ account: {id:"supervisor"} }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate, useLocation: () => ({pathname:'/supervisor/projects',search:state.search}) }))
vi.mock('../../../frontend/supervisor/src/i18n/i18nContext', () => ({ useI18n: () => ({ t: (k: string) => k, tp: (k: string) => k, language: state.language }) }))
vi.mock('../../../frontend/supervisor/src/state/supervisor/accountContext', () => ({ useAccount: () => ({ profile: { name: 'Supervisor', photo: state.photo } }), profileInitial: () => 'S' }))
vi.mock('../../../frontend/supervisor/src/state/supervisor/notificationsContext', () => ({ useNotifications: () => ({ unreadCount: 2 }) }))
vi.mock('../../../frontend/supervisor/src/state/supervisor/issuesStore', () => ({ useIssues: () => [[{ id: 'i1', title: 'Sensor issue' }]] }))
vi.mock('../../../frontend/supervisor/src/state/storage', () => ({ readStored: (_key: string, fallback: unknown) => fallback }))
vi.mock('../../../frontend/supervisor/src/data/supervisor/progressMockData', () => ({ progressProjects: [{ code: 'P1', name: 'Progress' }] }))
vi.mock('../../../frontend/supervisor/src/data/supervisor/weeklyReportsMockData', () => ({ weeklyTeamReports: [{ id: 'r1', weekId: 'w1', team: { name: 'Team', projectName: 'Project' } }], reportWeeks: [{ id: 'w1', number: 1 }] }))
vi.mock('../../../frontend/supervisor/src/data/supervisor/projectsMockData', () => ({ supervisedProjects: [{ name: 'Project', code: 'P1', team: 'Team' }] }))
vi.mock('../../../frontend/supervisor/src/data/supervisor/studentsMockData', () => ({ supervisedStudents: [{ name: 'Sara', universityId: '100', project: 'Project' }] }))
vi.mock('../../../shared/web/WorkshopMapViewer', () => ({ WorkshopMapViewer: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Close map</button> }))
vi.mock('../../../frontend/supervisor/src/components/supervisor/tasks/ActionDialog', () => ({ ActionDialog: ({ children, onClose }: { children: React.ReactNode; onClose: () => void }) => <div role="dialog"><button onClick={onClose}>Close dialog</button>{children}</div> }))
vi.mock('../../../shared/project-work/useSupervisedProjects', () => ({ useSupervisedProjects: () => ({ projects: state.projects, loading: false, error: null }) }))
import { SupervisorTopBar } from '../../../frontend/supervisor/src/components/supervisor/SupervisorTopBar'

it('opens the authorized map and preserves existing supervisor navigation', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.navigate.mockClear()
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<SupervisorTopBar />))
  const click = async (selector: string) => { await act(async () => (host.querySelector(selector) as HTMLButtonElement).click()) }
  await click('button[aria-label="Workshop map"]')
  expect(host.textContent).toContain('Close map')
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Close map')!.click())
  expect(host.textContent).not.toContain('Close map')
  await click('button[aria-label="topbar.notifications"]')
  expect(state.navigate).toHaveBeenCalledWith('/supervisor/notifications')
  await click('button[aria-label="topbar.openProfile"]')
  expect(state.navigate).toHaveBeenCalledWith('/supervisor/profile')
  await click('.semester-pill')
  await act(async () => host.querySelector<HTMLButtonElement>('.mp-semester-option')!.click())
  expect(state.navigate).toHaveBeenCalledWith({pathname:'/supervisor/projects',search:'?term=current'})
  await act(async () => root.unmount()); host.remove()
})

it('supports search, an empty result and demo-mode notification access', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = false; state.navigate.mockClear()
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<SupervisorTopBar />))
  expect(host.querySelector('button[aria-label="Workshop map"]')).toBeNull()
  expect(host.querySelector('button[aria-label="topbar.notificationsUnread"]')).toBeTruthy()
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })))
  expect(host.querySelector('[role="dialog"]')).toBeTruthy()
  const inputs = host.querySelectorAll<HTMLInputElement>('input[type="search"]')
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[1], 'no-such-item'); inputs[1].dispatchEvent(new Event('input', { bubbles: true })) })
  expect(host.querySelector('[role="status"]')).toBeTruthy()
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[1], 'projects'); inputs[1].dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'nav.projects')!.click())
  expect(state.navigate).toHaveBeenCalledWith('/supervisor/projects')
  await act(async () => root.unmount()); host.remove()
})

it('supports keyboard search, photo avatars, and respects existing dialogs', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); state.api = true; state.photo = '/avatar.png'
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host)
  await act(async () => root.render(<SupervisorTopBar />))
  expect(host.querySelector('.avatar img')).toBeTruthy()
  const openDialog = document.createElement('dialog'); openDialog.setAttribute('open', ''); document.body.appendChild(openDialog)
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true })))
  expect(host.querySelector('[role="dialog"]')).toBeNull()
  openDialog.remove()
  const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
  await act(async () => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  expect(host.querySelector('[role="dialog"]')).toBeTruthy()
  await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === 'Close dialog')!.click())
  expect(host.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => root.unmount()); host.remove(); state.photo = null
})
it.each(['en','ar'])('preserves real project search and semester filtering alongside the map (%s)',async language=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});state.api=true;state.language=language;state.navigate.mockClear();
 state.projects=[{id:'real-1',name:'Actual project',projectNumber:'REAL1',term:{name:'Current term'},students:[{name:'Actual student'}],tasks:[{title:'Actual task'}],issues:[{title:'Actual issue'}]},{id:'real-2',name:'Second project',term:{name:'Current term'},students:[],tasks:[],issues:[]}];
 const choose=vi.fn(),host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 await act(async()=>root.render(<SupervisorTopBar semesterFilter={{value:language==='en'?'current':'unknown',options:[{id:'current',label:'Current term',detail:'Current projects'},{id:'old',label:'Previous term'}],onChange:choose}}/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.semester-pill')!.click());
 const options=host.querySelectorAll<HTMLButtonElement>('.mp-semester-option');expect(options.length).toBe(2);await act(async()=>options[1].click());expect(choose).toHaveBeenCalledWith('old');expect(host.querySelector('[role="dialog"]')).toBeNull();
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true})));
 const search=host.querySelectorAll<HTMLInputElement>('input[type="search"]')[1];
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'Actual student');search.dispatchEvent(new Event('input',{bubbles:true}))});
 const result=[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Actual student'))!;expect(result).toBeTruthy();await act(async()=>result.click());expect(state.navigate).toHaveBeenCalledWith('/supervisor/projects?project=real-1');
 await act(async()=>root.unmount());host.remove();state.projects=[];state.language='en';
});

it.each(['en','ar'])('default semester selector includes archived projects and updates the current route (%s)', async language=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});state.api=true;state.language=language;state.navigate.mockClear();
 state.projects=[{id:'p',name:'Archived project',projectNumber:'OLD',readOnly:true,term:{id:'old-term',name:'Previous term',startsOn:'2025-09-01',endsOn:'2026-01-31'},students:[],tasks:[],issues:[]}, {id:'c',name:'Current project',term:{id:'current-term',name:'Current term',startsOn:'2026-11-23',endsOn:'2027-03-23'},students:[],tasks:[],issues:[]}];
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 await act(async()=>root.render(<SupervisorTopBar/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.semester-pill')!.click());
 const option=[...host.querySelectorAll<HTMLButtonElement>('.mp-semester-option')].find(b=>b.textContent?.includes('Previous term'))!;
 expect(option).toBeTruthy();await act(async()=>option.click());
 expect(state.navigate).toHaveBeenCalledWith({pathname:'/supervisor/projects',search:'?term=old-term'});
 await act(async()=>root.unmount());host.remove();state.projects=[];state.language='en';
});

it('keeps the selected previous semester visible after a route reload',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});state.api=true;state.search='?term=old';
 state.projects=[{id:'p',name:'Old',term:{id:'old',name:'Archived semester'},readOnly:true,students:[],tasks:[],issues:[]}];
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 await act(async()=>root.render(<SupervisorTopBar/>));
 expect(host.querySelector('.semester-pill')!.textContent).toContain('Archived semester');
 await act(async()=>root.unmount());host.remove();state.search='';state.projects=[];
});
