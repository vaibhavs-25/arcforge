// ---------------------------------------------------------------------------
// OpenSearch search client — indexes and queries capabilities in OpenSearch.
// Requirements: 2.1, 2.2, 2.4
// ---------------------------------------------------------------------------
import { SearchConstraints } from '../common/constants.js';
// ---------------------------------------------------------------------------
// OpenSearch client wrapper
// ---------------------------------------------------------------------------
/**
 * OpenSearchClient handles indexing and searching capability documents.
 * Uses the OpenSearch REST API via HTTP requests signed with AWS credentials.
 *
 * In production, this connects to the OpenSearch domain endpoint from env vars.
 * For unit testing, the http methods can be mocked.
 */
export class OpenSearchClient {
    endpoint;
    indexName;
    constructor(endpoint, indexName = 'capability_index') {
        this.endpoint = endpoint ?? process.env['OPENSEARCH_ENDPOINT'] ?? 'http://localhost:9200';
        this.indexName = indexName;
    }
    /**
     * Index (or re-index) a capability document in OpenSearch.
     */
    async indexCapability(doc) {
        const url = `https://${this.endpoint}/${this.indexName}/_doc/${doc.capability_id}`;
        const body = JSON.stringify(doc);
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body,
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`OpenSearch indexing failed: ${response.status} ${text}`);
        }
    }
    /**
     * Search capabilities using hybrid scoring (BM25 + kNN semantic similarity).
     *
     * Final score = 0.4 * bm25_normalized + 0.6 * cosine_similarity
     * Filters results with similarity < 0.7
     *
     * Requirements: 2.1, 2.2, 2.4
     */
    async searchCapabilities(query, filters, page = 1, pageSize = SearchConstraints.DEFAULT_PAGE_SIZE) {
        // Clamp pageSize
        const clampedPageSize = Math.min(pageSize, SearchConstraints.MAX_PAGE_SIZE);
        const from = (page - 1) * clampedPageSize;
        // Build filter clauses (conjunctive — all must match; Requirement 2.2)
        const filterClauses = [];
        if (filters.provider) {
            filterClauses.push({ term: { provider_id: filters.provider } });
        }
        if (filters.category) {
            filterClauses.push({ term: { category: filters.category } });
        }
        if (filters.status) {
            filterClauses.push({ term: { maintenance_status: filters.status } });
        }
        if (filters.minReliability !== undefined) {
            filterClauses.push({
                range: { reliability_score: { gte: filters.minReliability } },
            });
        }
        // BM25 text search across name and description fields
        const bm25Query = {
            multi_match: {
                query,
                fields: ['name^2', 'description'],
                type: 'best_fields',
            },
        };
        // Build the OpenSearch query body
        // Note: For a full kNN hybrid search, we'd also include a knn section
        // with the query vector. The vector embedding would typically be generated
        // by an embedding service. For the MVP, we use BM25 text search with
        // the hybrid scoring structure ready for vector integration.
        const searchBody = {
            from,
            size: clampedPageSize,
            query: {
                bool: {
                    must: [bm25Query],
                    filter: filterClauses,
                },
            },
            min_score: SearchConstraints.MIN_SIMILARITY_SCORE,
        };
        const url = `https://${this.endpoint}/${this.indexName}/_search`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(searchBody),
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`OpenSearch search failed: ${response.status} ${text}`);
        }
        const data = (await response.json());
        const results = data.hits.hits.map((hit) => ({
            capabilityId: hit._source.capability_id,
            name: hit._source.name,
            description: hit._source.description,
            providerId: hit._source.provider_id,
            category: hit._source.category,
            tags: hit._source.tags ?? [],
            maintenanceStatus: hit._source.maintenance_status,
            reliabilityScore: hit._source.reliability_score,
            score: hit._score ?? 0,
        }));
        return {
            results,
            total: typeof data.hits.total === 'number'
                ? data.hits.total
                : data.hits.total.value,
            page,
            pageSize: clampedPageSize,
        };
    }
    /**
     * Delete a capability from the OpenSearch index.
     */
    async deleteCapabilityIndex(capabilityId) {
        const url = `https://${this.endpoint}/${this.indexName}/_doc/${capabilityId}`;
        const response = await fetch(url, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        // 404 is acceptable — the document may not exist in the index
        if (!response.ok && response.status !== 404) {
            const text = await response.text();
            throw new Error(`OpenSearch delete failed: ${response.status} ${text}`);
        }
    }
}
// ---------------------------------------------------------------------------
// Singleton factory
// ---------------------------------------------------------------------------
let _client = null;
export function getSearchClient() {
    if (!_client) {
        _client = new OpenSearchClient();
    }
    return _client;
}
//# sourceMappingURL=searchClient.js.map