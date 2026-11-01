export function layoutDayEvents(events) {
  const sorted = events.slice().sort((a, b) => a.startTime.localeCompare(b.startTime) || b.endTime.localeCompare(a.endTime));
  const result = [];
  let cluster = [], laneEnds = [], clusterEnd = '';
  function flush() {
    result.push(...cluster.map(event => ({ ...event, columns: laneEnds.length })));
    cluster = []; laneEnds = []; clusterEnd = '';
  }
  for (const event of sorted) {
    if (cluster.length && event.startTime >= clusterEnd) flush();
    let lane = laneEnds.findIndex(end => end <= event.startTime);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = event.endTime;
    cluster.push({ ...event, column: lane });
    if (event.endTime > clusterEnd) clusterEnd = event.endTime;
  }
  flush();
  return result;
}
