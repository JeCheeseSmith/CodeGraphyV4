import { LightningElement, api, wire } from 'lwc';
import getContacts from '@salesforce/apex/ContactController.getContacts';
import { formatName } from 'c/formatHelper';

export default class ContactList extends LightningElement {
    @api recordId;
    @wire(getContacts, { accountId: '$recordId' }) contacts;

    get names() {
        return (this.contacts.data || []).map((contact) => formatName(contact.Name));
    }
}
