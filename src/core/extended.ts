import {movement} from './movement'
import type {Session} from './metrics'
import {unsupported} from './guard'
import {management,update} from './management'
import {cacheTrials} from './cache'
/** Run specialized workloads on the prepared fixture set. */
export async function extended(s: Session) {
  switch(s.c.pattern) {
    case 'management': return management(s)
    case 'update': return update(s)
    case 'cache': return cacheTrials(s)
    case 'movement': return movement(s)
    case 'mixed': case 'peer': unsupported('Pending workload')
  }
}
