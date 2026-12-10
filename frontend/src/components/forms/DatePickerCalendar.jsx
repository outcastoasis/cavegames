import DatePicker from "react-datepicker";
import { de } from "date-fns/locale/de";
import "react-datepicker/dist/react-datepicker.css";

export default function DatePickerCalendar(props) {
  return <DatePicker locale={de} {...props} />;
}
