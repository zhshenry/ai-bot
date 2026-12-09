import type { FeedbackImageType } from './feedback.mjs';
export const feedbackImageLimit: number;
export const feedbackImageBytes: number;
export function feedbackImageType(data: Uint8Array): FeedbackImageType | undefined;
export function feedbackImageProblem(data: Uint8Array, count?: number): 'count' | 'empty' | 'size' | 'type' | undefined;
export function feedbackImageName(index: number, type: FeedbackImageType): string;
