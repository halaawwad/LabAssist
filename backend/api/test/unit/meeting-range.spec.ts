import { MeetingsService } from '../../src/meetings/meetings.module';
import { Database } from '../../src/database/database.service';
import { Actor } from '../../src/common/security/identity';

it('uses one clock reading for both default range boundaries', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValueOnce(1_800_000_000_000).mockReturnValueOnce(1_800_000_000_001);
  try {
    const db = { $queryRaw: jest.fn().mockResolvedValue([]) } as unknown as Database;
    await expect(new MeetingsService(db).list({ id:'00000000-0000-4000-8000-000000000001' } as Actor, {})).resolves.toEqual([]);
    expect(clock).toHaveBeenCalledTimes(1);
  } finally { clock.mockRestore(); }
});
