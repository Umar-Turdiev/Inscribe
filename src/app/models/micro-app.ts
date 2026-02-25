import { UINode } from './ui-node';

export interface MicroAppRecord {
  id: string;
  title: string;
  createdAt: number;
}

export interface BuiltMicroApp {
  record: MicroAppRecord;
  layout: UINode;
}
