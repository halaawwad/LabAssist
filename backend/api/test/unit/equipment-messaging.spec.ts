import { Role } from '../../src/common/security/identity';
import { WorkshopEquipmentController, WorkshopEquipmentService } from '../../src/workshop-equipment/workshop-equipment.module';
import { MessagesController, MessagesService } from '../../src/messages/messages.module';

const actor = (role: Role) => ({ id: '00000000-0000-4000-8000-000000000001', role }) as never;
const manager = actor(Role.WORKSHOP_MANAGER), student = actor(Role.STUDENT), supervisor = actor(Role.SUPERVISOR);
const project = '00000000-0000-4000-8000-000000000002';

describe('equipment authorization and validation', () => {
  const tx = { $queryRaw: jest.fn(), $executeRaw: jest.fn() };
  const db = { $queryRaw: jest.fn(), $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  const service = new WorkshopEquipmentService(db as never);
  beforeEach(() => jest.clearAllMocks());

  it('only permits managers to obtain request ids and change equipment', async () => {
    expect(service.requestId(manager).id).toMatch(/^[0-9a-f-]{36}$/);
    expect(() => service.requestId(student)).toThrow('Workshop manager required');
    await expect(service.handover(student, project, { requestId: project })).rejects.toThrow('Workshop manager required');
    await expect(service.returns(supervisor, project, { requestId: project, items: ['Multimeter'] })).rejects.toThrow('Workshop manager required');
    await expect(service.list(supervisor)).rejects.toThrow('Equipment access denied');
  });
  it('rejects empty, duplicate, and unknown return selections before writing', async () => {
    for (const items of [[], ['Multimeter', 'Multimeter'], ['Unknown']])
      await expect(service.returns(manager, project, { requestId: project, items })).rejects.toThrow('Select valid equipment items');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects missing groups and unresolved legacy handovers', async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.handover(manager, project, { requestId: project })).rejects.toThrow('Group not found');
    tx.$queryRaw.mockResolvedValueOnce([{ termId: project }]).mockResolvedValueOnce([{ id: project, fixed: false, request: null }]);
    await expect(service.handover(manager, project, { requestId: project })).rejects.toThrow('Legacy handover requires review');
  });
  it('rejects reuse of a return request with a different payload', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ id: project, termId: project }]).mockResolvedValueOnce([{ payload: ['Wire Cutter'] }]);
    await expect(service.returns(manager, project, { requestId: project, items: ['Multimeter'] })).rejects.toThrow('Request already used with different items');
  });
  it('routes controller requests to the corresponding authorized service method', async () => {
    const fake = { requestId: jest.fn(), list: jest.fn(), handover: jest.fn(), returns: jest.fn() };
    const controller = new WorkshopEquipmentController(fake as never), req = { actor: manager }, dto = { requestId: project };
    controller.requestId(req); controller.list(req); controller.handover(req, project, dto); controller.returns(req, project, { ...dto, items: ['Multimeter'] });
    expect(fake.requestId).toHaveBeenCalledWith(manager); expect(fake.list).toHaveBeenCalledWith(manager);
    expect(fake.handover).toHaveBeenCalledWith(manager, project, dto); expect(fake.returns).toHaveBeenCalledWith(manager, project, { ...dto, items: ['Multimeter'] });
  });
});

describe('equipment message authorization and validation', () => {
  const tx = { $queryRaw: jest.fn(), $executeRaw: jest.fn() };
  const db = { $queryRaw: jest.fn(), $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  const service = new MessagesService(db as never);
  beforeEach(() => jest.clearAllMocks());
  it('rejects other roles, blank messages and unauthorized conversations', async () => {
    expect(() => service.list(supervisor)).toThrow('Messaging access denied');
    await expect(service.read(supervisor, project)).rejects.toThrow('Messaging access denied');
    await expect(service.openReminder(student, { projectId: project, studentId: project })).rejects.toThrow('Workshop manager required');
    await expect(service.send(student, project, { requestId: project, body: '  ' })).rejects.toThrow('Message required');
    db.$queryRaw.mockResolvedValueOnce([{ ok: false }]);
    await expect(service.send(student, project, { requestId: project, body: 'hello' })).rejects.toThrow('Conversation not found');
    tx.$queryRaw.mockResolvedValueOnce([{ ok: false }]);
    await expect(service.read(student, project)).rejects.toThrow('Conversation not found');
  });
  it('rejects reminders when the student or outstanding items are ineligible', async () => {
    tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(service.openReminder(manager, { projectId: project, studentId: project })).rejects.toThrow('No outstanding equipment or eligible student');
  });
  it('authorizes request-id and delegates controller operations', () => {
    const fake = { list: jest.fn(), openReminder: jest.fn(), read: jest.fn(), send: jest.fn() };
    const controller = new MessagesController(fake as never), req = { actor: manager }, dto = { projectId: project, studentId: project };
    expect(controller.requestId(req).id).toMatch(/^[0-9a-f-]{36}$/);
    expect(() => controller.requestId({ actor: supervisor })).toThrow('Messaging access denied');
    controller.list(req); controller.reminder(req, dto); controller.read(req, project); controller.send(req, project, { requestId: project, body: 'hello' });
    expect(fake.list).toHaveBeenCalledWith(manager); expect(fake.openReminder).toHaveBeenCalledWith(manager, dto);
    expect(fake.read).toHaveBeenCalledWith(manager, project); expect(fake.send).toHaveBeenCalledWith(manager, project, { requestId: project, body: 'hello' });
  });
});
