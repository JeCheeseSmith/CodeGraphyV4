import { LightningElement, api } from 'lwc';
import { formatName } from 'c/formatHelper';

export default class ContactCard extends LightningElement {
    @api contact;

    get displayName() {
        return formatName(this.contact?.Name);
    }
}
