import { describe, expect, it } from 'vitest'
import { sortStopsByWttTime } from './wttOrder'

const td = (t: string, at: string, src = 'td') => ({ t, wtp: at, atp: at, actualSource: src })
const stops = [
  { t: 'NTNG', wtd: '08:45', atd: '09:22:23', actualSource: 'darwin' },
  td('NTNGMJN', '09:23:50'), td('LENTNNJ', '09:24:30'), td('RADFDJ', '09:26'), td('ILKES', '09:34:26'), td('LGML', '09:38:03'), td('IRNVLJN', '09:41:21'),
  { t: 'ALFRETN', wta: '09:06', wtd: '09:07', pta: '09:07', ata: '09:46', atd: '09:47', actualSource: 'darwin' },
  td('MRTO', '09:51:21'), td('CLAYXNJ', '09:54:20'), td('CHFDSJ', '09:57:26'),
  { t: 'CHFD', wta: '09:21', wtd: '09:22', ata: '10:01', atd: '10:03', actualSource: 'darwin' },
  td('DRONFLD', '10:13:36'), td('DOREWJ', '10:20:53'), td('GRNDLFD', '10:24:33'), td('HATHRSG', '10:29:21'), td('BAMFORD', '10:31:11'),
  { t: 'HOPD', wtp: '10:32', atp: '10:32:47', actualSource: 'td' },
  td('HAZLGHJ', '10:49:36'), td('HAZL', '10:51', 'inferred'), td('WMOR', '10:52:14'), td('DAVNPRT', '10:53:30'), td('STKPE1', '10:54:29'), td('STKPE2', '10:55:35'),
  { t: 'STKP', wta: '10:24', wtd: '10:25', ata: '10:56', atd: '10:58', eta: '11:06', etd: '10:56', actualSource: 'darwin' },
  td('HTNOJN', '11:00:29'), td('LVHM', '11:02:36'), td('ARDWKEJ', '11:05:07'),
  { t: 'MNCRPIC', wta: '10:35', wtd: '10:37', ata: '11:07', atd: '11:09:36', actualSource: 'darwin' },
  { t: 'MNCROXR', wta: '10:39', wtd: '10:41', ata: '11:11', atd: '11:14:21', actualSource: 'darwin' },
  td('MNCRDGT', '11:14:50'), td('ECCLES', '11:20:59'), td('NWTNLW', '11:31:48'), td('LVRPLCS', '11:55:05'),
  { t: 'LVRPLSH', wta: '11:29', ata: '12:00', actualSource: 'darwin' },
]
describe('1Z60 real data', () => {
  it('keeps the order the server sent, whatever order it arrives in', () => {
    const want = stops.map((s) => s.t)
    expect(sortStopsByWttTime(stops).map((s) => s.t)).toEqual(want)
    const shuffled = [...stops].reverse()
    expect(sortStopsByWttTime(shuffled).map((s) => s.t)).toEqual(want)
  })
})
