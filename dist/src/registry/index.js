// Registry module — barrel export
export { createCapability, getCapabilityById, checkNameUniqueness, updateCapability, searchCapabilitiesDb, incrementSuccessCounter, incrementFailureCounter, calculateReliabilityScore } from './repository.js';
export { createVersion, getVersion, listVersions, getLatestActiveVersion, deprecateVersion, getAvailableVersionNumbers } from './versionRepository.js';
export { createProvider, getProvider, getProviderByApiKey } from './providerRepository.js';
export { OpenSearchClient, getSearchClient } from './searchClient.js';
//# sourceMappingURL=index.js.map