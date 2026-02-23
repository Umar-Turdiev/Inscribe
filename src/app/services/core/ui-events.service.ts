import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class UiEventsService {
  readonly events$ = new Subject<any>();
}
