import { supabase as defaultClient, type Client } from './supabase';

// A photo from the image picker. On the web the picker hands over the file itself, so it is uploaded
// as it is: reading it back from its blob: or data: address can be refused by the page's security rules
// (or by an older saved copy of the page), which showed members "Failed to fetch".
export type PickedPhoto = { uri: string; file?: File | Blob | null };

export async function photoBody(photo: PickedPhoto): Promise<Blob | ArrayBuffer> {
  if (photo.file) return photo.file;
  const res = await fetch(photo.uri);
  return res.arrayBuffer();
}

// Uploads a photo into the member's own KYC folder and returns its storage path.
export async function uploadKycPhoto(userId: string, kind: 'id-front' | 'id-back' | 'selfie', photo: PickedPhoto, client: Client = defaultClient) {
  let body: Blob | ArrayBuffer;
  try { body = await photoBody(photo); } catch { throw new Error('Could not read the photo. Take it again.'); }
  const path = `${userId}/${kind}-${Date.now()}.jpg`;
  const { error } = await client.storage.from('kyc').upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('Could not upload the photo. Check your connection and try again.');
  return path;
}
