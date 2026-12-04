import { http } from '@google-cloud/functions-framework';
import { createApp } from './app';
import { readSettings } from './settings';

// The deployed entry point, registered as `retrieval` (deploy with --entry-point=retrieval).
http('retrieval', createApp(readSettings()));
