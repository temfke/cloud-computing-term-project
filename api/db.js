// Cosmos DB for NoSQL. No keys: the account only accepts Entra ID, and the API
// signs in with its managed identity (role: Cosmos DB Built-in Data Contributor).
import { CosmosClient } from '@azure/cosmos';
import { ManagedIdentityCredential } from '@azure/identity';

const { COSMOS_ENDPOINT, COSMOS_DATABASE, COSMOS_CONTAINER } = process.env;

const client = new CosmosClient({ endpoint: COSMOS_ENDPOINT, aadCredentials: new ManagedIdentityCredential() });
const photos = client.database(COSMOS_DATABASE).container(COSMOS_CONTAINER);

// Documents: { id, userId, fileName, contentType, size, status, createdAt, originalKey, thumbnailKey? }
// Partition key: /userId, so a user's gallery is a single-partition query.
export async function listPhotos(userId) {
  const { resources } = await photos.items
    .query(
      { query: 'SELECT * FROM c WHERE c.userId = @userId ORDER BY c.createdAt DESC', parameters: [{ name: '@userId', value: userId }] },
      { partitionKey: userId },
    )
    .fetchAll();
  return resources;
}

export async function createPhoto(doc) {
  const { resource } = await photos.items.create(doc);
  return resource;
}

// Returns false if the photo does not exist.
export async function markReady(userId, photoId, thumbnailKey) {
  try {
    await photos.item(photoId, userId).patch([
      { op: 'set', path: '/status', value: 'ready' },
      { op: 'set', path: '/thumbnailKey', value: thumbnailKey },
    ]);
    return true;
  } catch (err) {
    if (err.code === 404) return false;
    throw err;
  }
}
