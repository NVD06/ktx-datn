import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/prisma.js';
import { terminate } from '../src/modules/contracts/contract.service.js';
import { bill, cancel, sheet } from '../src/modules/invoices/utility.service.js';
import type { AuthUser } from '../src/types/auth-user.js';
import { currentMonthVN, monthStartVN, shiftMonth } from '../src/utils/date-vn.js';
import { createActiveContract, createAdmin, createBuilding, createRoom, createStudent } from './factory.js';

const DAY = 24 * 60 * 60 * 1000;

describe('Chốt điện nước của phòng theo tháng (US-04.2)', () => {
  const thisMonth = currentMonthVN();
  const lastMonth = shiftMonth(thisMonth, -1);
  const longBefore = new Date(monthStartVN(lastMonth).getTime() - 60 * DAY);
  const reading = { electricOld: 100, electricNew: 200, waterOld: 10, waterNew: 20 };
  let admin: AuthUser;
  let students: AuthUser[];
  let buildingId: string;
  let room: Awaited<ReturnType<typeof createRoom>>;

  const billRoom = (period: string) => bill(admin, { buildingId, period, readings: [{ roomId: room.id, ...reading }] });
  const row = async (period: string) => (await sheet(admin, { buildingId, period })).rooms[0];
  const invoices = () => prisma.invoice.findMany({ where: { type: 'UTILITY' }, select: { contractId: true, splitCount: true } });

  beforeEach(async () => {
    buildingId = (await createBuilding('MALE')).id;
    room = await createRoom(buildingId, 2);
    admin = await createAdmin();
    students = [await createStudent('MALE'), await createStudent('MALE')];
  });

  it('SV ký sau khi hết tháng thì không bị chia tiền tháng đó, dù kỳ ở bắt đầu từ trước', async () => {
    const living = await createActiveContract(students[0]!, room.beds[0]!, { startDate: longBefore });
    await createActiveContract(students[1]!, room.beds[1]!, { startDate: longBefore, signedAt: monthStartVN(thisMonth) });
    expect(await row(lastMonth)).toMatchObject({ residents: 1 });
    expect(await row(thisMonth)).toMatchObject({ residents: 2 });
    await billRoom(lastMonth);
    expect(await invoices()).toEqual([{ contractId: living.id, splitCount: 1 }]);
  });

  it('phòng đã chốt mà đổi hết người thì vẫn là đã chốt, không lập lần hai cho người mới', async () => {
    const left = await createActiveContract(students[0]!, room.beds[0]!, { startDate: longBefore });
    await billRoom(thisMonth);
    await terminate(admin, left.id, 'Trả phòng');
    await createActiveContract(students[1]!, room.beds[0]!, { startDate: longBefore });
    expect(await row(thisMonth)).toMatchObject({ billed: true, residents: 1 });
    expect(await billRoom(thisMonth)).toMatchObject({ invoiceCount: 0, skipped: [{ reason: 'BILLED' }] });
    expect(await invoices()).toEqual([{ contractId: left.id, splitCount: 1 }]);
  });

  it('đã chốt tháng sau thì không chốt được tháng trước, hủy tháng sau rồi mới chốt được', async () => {
    await createActiveContract(students[0]!, room.beds[0]!, { startDate: longBefore });
    await billRoom(thisMonth);
    expect(await row(lastMonth)).toMatchObject({ billed: false, cancelBlock: 'LATER_BILLED' });
    expect(await billRoom(lastMonth)).toMatchObject({ invoiceCount: 0, skipped: [{ reason: 'LATER_BILLED' }] });
    await cancel(admin, { roomId: room.id, period: thisMonth });
    expect(await billRoom(lastMonth)).toMatchObject({ invoiceCount: 1, skipped: [] });
  });
});
