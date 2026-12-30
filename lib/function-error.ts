import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from '@supabase/supabase-js';

// Turns an error from supabase.functions.invoke into something to show a
// person. The library's own messages ("Edge Function returned a non-2xx
// status code") mean nothing to them.
export async function functionErrorMessage(error: unknown): Promise<string> {
  if (error instanceof FunctionsFetchError) {
    return "Couldn't reach Wotri. Check your connection and try again.";
  }

  if (error instanceof FunctionsRelayError) {
    return 'Wotri is having trouble right now. Try again in a minute.';
  }

  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response | undefined;

    // Our functions send { error: "..." } written for people.
    try {
      const body = await response?.clone().json();
      if (typeof body?.error === 'string' && body.error) return body.error;
    } catch {
      // Not JSON: fall back to the status below.
    }

    const status = response?.status ?? 0;
    if (status === 413) return 'That photo is too large. Try a smaller one.';
    if (status === 429) return 'Too many tries right now. Try again in a minute.';
    if (status === 401 || status === 403) {
      return 'Please sign in again and try once more.';
    }
    if (status === 504 || status === 546) {
      return 'That took too long. Try again.';
    }
  }

  return 'Something went wrong. Try again.';
}

// A dropped connection is worth one more try before giving up.
export function isConnectionError(error: unknown) {
  return error instanceof FunctionsFetchError;
}
