import { isLocalDevLoginBypassEnabled } from '@/utils/localDevFlags'

/** The signed-in station editor's Firebase ID token, or '' on the local dev bypass. */
export async function adminIdToken(): Promise<string> {
  if (isLocalDevLoginBypassEnabled()) return ''
  const firebase = await import('@/services/firebase')
  await firebase.initializeFirebase()
  return (await firebase.getFirebaseAuth()?.currentUser?.getIdToken()) ?? ''
}
