// Bodies of the UC-05 resolution endpoints: accept (6), reject (6a) and ask the employee (6b).
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  CORRECTABLE_FIELDS,
  SIGNAL_REVIEW_NAMES,
  type CorrectableField,
  type SignalReviewName,
} from '../alert-resolution-rules.js';

const MAXIMUM_TEXT_LENGTH = 500;
const MAXIMUM_CORRECTION_LENGTH = 100;
const SIGNAL_COUNT = 12;
const SIGNAL_CODE_PATTERN = /^S\d{2}$/;

/** RN15: Contaduría's verdict on one failed signal. */
export class SignalReviewItem {
  @Matches(SIGNAL_CODE_PATTERN)
  code: string;

  @IsIn(SIGNAL_REVIEW_NAMES)
  review: SignalReviewName;
}

/** UC-05 step 5: one read field fixed by Contaduría (D44 lists which). */
export class CorrectionItem {
  @IsIn(CORRECTABLE_FIELDS)
  field: CorrectableField;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMUM_CORRECTION_LENGTH)
  value: string;
}

export class AcceptAlertRequest {
  @IsArray()
  @ArrayMaxSize(SIGNAL_COUNT)
  @ValidateNested({ each: true })
  @Type(() => SignalReviewItem)
  signalReviews: SignalReviewItem[];

  @IsArray()
  @ArrayMaxSize(CORRECTABLE_FIELDS.length)
  @ValidateNested({ each: true })
  @Type(() => CorrectionItem)
  corrections: CorrectionItem[];
}

/** RN16: the reason is required and the employee reads it. */
export class RejectAlertRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMUM_TEXT_LENGTH)
  reason: string;
}

/** UC-05 6b: what Contaduría asks the employee (a new photo or a clarification). */
export class InformationRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMUM_TEXT_LENGTH)
  message: string;
}
