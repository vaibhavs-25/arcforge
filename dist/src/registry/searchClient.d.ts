export interface CapabilitySearchDocument {
    capability_id: string;
    name: string;
    description: string;
    description_vector?: number[];
    provider_id: string;
    category: string | null;
    tags: string[];
    maintenance_status: string;
    reliability_score: number;
    created_at: string;
}
export interface SearchFilters {
    provider?: string;
    category?: string;
    minReliability?: number;
    status?: string;
}
export interface SearchResult {
    capabilityId: string;
    name: string;
    description: string;
    providerId: string;
    category: string | null;
    tags: string[];
    maintenanceStatus: string;
    reliabilityScore: number;
    score: number;
}
export interface SearchResponse {
    results: SearchResult[];
    total: number;
    page: number;
    pageSize: number;
}
/**
 * OpenSearchClient handles indexing and searching capability documents.
 * Uses the OpenSearch REST API via HTTP requests signed with AWS credentials.
 *
 * In production, this connects to the OpenSearch domain endpoint from env vars.
 * For unit testing, the http methods can be mocked.
 */
export declare class OpenSearchClient {
    private readonly endpoint;
    private readonly indexName;
    constructor(endpoint?: string, indexName?: string);
    /**
     * Index (or re-index) a capability document in OpenSearch.
     */
    indexCapability(doc: CapabilitySearchDocument): Promise<void>;
    /**
     * Search capabilities using hybrid scoring (BM25 + kNN semantic similarity).
     *
     * Final score = 0.4 * bm25_normalized + 0.6 * cosine_similarity
     * Filters results with similarity < 0.7
     *
     * Requirements: 2.1, 2.2, 2.4
     */
    searchCapabilities(query: string, filters: SearchFilters, page?: number, pageSize?: number): Promise<SearchResponse>;
    /**
     * Delete a capability from the OpenSearch index.
     */
    deleteCapabilityIndex(capabilityId: string): Promise<void>;
}
export declare function getSearchClient(): OpenSearchClient;
//# sourceMappingURL=searchClient.d.ts.map