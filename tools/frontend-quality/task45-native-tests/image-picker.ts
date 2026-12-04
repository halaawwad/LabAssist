export async function requestMediaLibraryPermissionsAsync() { return { granted: true }; }
export async function launchImageLibraryAsync() { return { canceled: true as const, assets: null }; }
