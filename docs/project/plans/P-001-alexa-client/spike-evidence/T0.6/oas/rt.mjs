import { zDevice, zListDevicesResponse } from './out-hey-tolerant/zod.gen.ts';
const ok = (n, r) => console.log(n, r.success ? 'OK' : 'FAIL ' + r.error.issues.map((i) => i.path.join('.') + ':' + i.code).join(','));
ok('extra field + unknown enum + null', zDevice.safeParse({ id: 'a', kind: 'NEWKIND', friendlyName: null, brandNew: 1 }));
ok('missing optional kind', zDevice.safeParse({ id: 'a' }));
ok('missing required id', zDevice.safeParse({ kind: 'LIGHT' }));
ok('wrong leaf type', zDevice.safeParse({ id: 'a', reachable: 'yes' }));
ok('list with extra', zListDevicesResponse.safeParse({ devices: [{ id: 'x', zz: 2 }], other: 1 }));
console.log('strip check:', JSON.stringify(zDevice.parse({ id: 'a', brandNew: 1 })));
console.log('union any:', JSON.stringify(zListDevicesResponse.parse({devices:[{id:'x', features:[{name:5}]}]})));
