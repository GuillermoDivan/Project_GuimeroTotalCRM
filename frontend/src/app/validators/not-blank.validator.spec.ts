import { FormControl } from '@angular/forms';
import { notBlankValidator } from './not-blank.validator';

describe('notBlankValidator', () => {
  it('rejects blank strings and accepts non-string or non-blank values', () => {
    expect(notBlankValidator(new FormControl('   '))).toEqual({ required: true });
    expect(notBlankValidator(new FormControl('\t'))).toEqual({ required: true });
    expect(notBlankValidator(new FormControl(' value '))).toBeNull();
    expect(notBlankValidator(new FormControl(10))).toBeNull();
  });
});
