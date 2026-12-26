// Turn one decoded SmartSpectra metrics payload into the small snapshot
// the game consumes. Field names follow the official Node.js metrics guide:
// metrics.breathing.rate, metrics.breathing.upperTrace,
// metrics.cardio.pulseRate, metrics.cardio.hrv[].rmssd,
// metrics.face.blinking[].detected, metrics.face.talking[].detected,
// metrics.face.expression.
// Anything the SDK did not produce stays null. Nothing is estimated here.

function lastValue(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const item = list[list.length - 1];
  if (item == null) return null;
  if (typeof item === 'number') return Number.isFinite(item) ? item : null;
  const value = item.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function lastDetected(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const item = list[list.length - 1];
  if (item == null || typeof item.detected !== 'boolean') return null;
  return item.detected;
}

export function extractSnapshot(metrics) {
  if (!metrics || typeof metrics !== 'object' || Buffer.isBuffer(metrics)) return null;
  const hrvList = metrics.cardio?.hrv;
  const hrv = Array.isArray(hrvList) && hrvList.length > 0 ? hrvList[hrvList.length - 1] : null;
  const expressionList = metrics.face?.expression;
  const expression = Array.isArray(expressionList) && expressionList.length > 0
    ? expressionList[expressionList.length - 1]
    : null;
  return {
    breathingRate: lastValue(metrics.breathing?.rate),
    chestTrace: lastValue(metrics.breathing?.upperTrace),
    abdomenTrace: lastValue(metrics.breathing?.lowerTrace),
    pulseRate: lastValue(metrics.cardio?.pulseRate),
    hrvRmssd: hrv && typeof hrv.rmssd === 'number' && Number.isFinite(hrv.rmssd) ? hrv.rmssd : null,
    blinking: lastDetected(metrics.face?.blinking),
    talking: lastDetected(metrics.face?.talking),
    expression: expression && typeof expression === 'object' ? expression : null,
  };
}

export function hasAnySignal(snapshot) {
  if (!snapshot) return false;
  return snapshot.breathingRate != null
    || snapshot.pulseRate != null
    || snapshot.chestTrace != null
    || snapshot.blinking != null;
}
