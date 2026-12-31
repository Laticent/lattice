/** The voice model with no voice behind it: Present's tests read on the silent rung, on the clock alone. */
export const silentVoice = {
	createVoiceModel: () => ({ synthOne: async () => ({ rung: 'silent', bytes: null, key: 'k' }), speakThis() {}, stop() {}, pause() {}, resume() {}, rung: () => 'silent', warm: () => {} }),
};
