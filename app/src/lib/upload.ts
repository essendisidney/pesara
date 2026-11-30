import { supabase as defaultClient, type Client } from './supabase';

// Uploads a photo into the member's own KYC folder and returns its storage path.
export async function uploadKycPhoto(userId: string, kind: 'id-front' | 'id-back' | 'selfie', uri: string, client: Client = defaultClient) {
  const res = await fetch(uri);
  const body = await res.arrayBuffer();
  const path = `${userId}/${kind}-${Date.now()}.jpg`;
  const { error } = await client.storage.from('kyc').upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('Could not upload the photo. Check your connection and try again.');
  return path;
}
